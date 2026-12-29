/** Parse and surgical line-level edits of monthly markdown. Pure string transforms. */
import { isValidDay } from '../dates';
import type { Cents, LocatedTxn, Txn } from '../model';
import { formatAmount, parseAmount } from './amount';

const DAY_HEADING_RE = /^## (\d{4}-\d{1,2}-\d{1,2})(?=\s|$)/;
const HEADING_RE = /^#{1,6}(?:\s|$)/;
const SECTION_HEADING_RE = /^#{2,6}(?:\s|$)/;
const FENCE_RE = /^\s*```/;
const FIELD_RE = /\[(time|category|amount)::\s*([^\]]*)\]/g;
const TASK_RE = /^\[[ xX]\](?:\s|$)/;
const TIME_RE = /^(\d{1,2}):(\d{2})$/;

interface BlockTxn {
	line: number;
	txn: Txn;
}

interface DayBlock {
	day: string;
	heading: number;
	/** Exclusive end: next heading of any kind, or EOF. */
	end: number;
	txns: BlockTxn[];
}

interface MonthDoc {
	lines: string[];
	blocks: DayBlock[];
	eol: string;
	/** First non-day H2+ heading outside fences; a new day must not land after it. */
	section: number | null;
}

/** Keep line terminators attached so unrelated bytes survive every edit. */
function splitLines(text: string): string[] {
	return text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
}

function bodyOf(line: string): string {
	if (line.endsWith('\r\n')) return line.slice(0, -2);
	if (line.endsWith('\n')) return line.slice(0, -1);
	return line;
}

function eolOf(line: string): string {
	return line.endsWith('\r\n') ? '\r\n' : '\n';
}

function parseTxnBody(body: string, day: string): Txn | null {
	if (!body.startsWith('- ') && !body.startsWith('* ')) return null;
	const rest = body.slice(2);
	if (TASK_RE.test(rest)) return null;
	let category = '';
	let amount: Cents | null = null;
	let time = '';
	const seen = new Set<string>();
	const consumed: Array<[number, number]> = [];
	for (const m of rest.matchAll(FIELD_RE)) {
		// First match per key wins; later duplicates are note text, not fields.
		if (seen.has(m[1])) continue;
		seen.add(m[1]);
		const start = m.index ?? 0;
		consumed.push([start, start + m[0].length]);
		if (m[1] === 'category') {
			category = m[2].trim();
		} else if (m[1] === 'amount') {
			amount = parseAmount(m[2]);
		} else {
			const t = TIME_RE.exec(m[2].trim());
			if (t && Number(t[1]) < 24 && Number(t[2]) < 60) time = t[1].padStart(2, '0') + ':' + t[2];
		}
	}
	if (!category || amount === null || amount === 0) return null;
	let note = '';
	let prev = 0;
	for (const [start, end] of consumed) {
		note += rest.slice(prev, start);
		prev = end;
	}
	note += rest.slice(prev);
	return { day, time, category, amount, note: note.trim() };
}

/** Day headings of other months terminate a block but are never edit targets: the file name's month is authoritative. */
function scan(text: string, month: string): MonthDoc {
	const lines = splitLines(text);
	const blocks: DayBlock[] = [];
	let current: DayBlock | null = null;
	let section: number | null = null;
	let inFence = false;
	let crlf = 0;
	let lf = 0;
	for (let i = 0; i < lines.length; i++) {
		const raw = lines[i];
		if (raw.endsWith('\r\n')) crlf++;
		else if (raw.endsWith('\n')) lf++;
		const body = bodyOf(raw);
		if (FENCE_RE.test(body)) {
			inFence = !inFence;
			continue;
		}
		if (inFence) continue;
		const dayMatch = DAY_HEADING_RE.exec(body);
		if (dayMatch || HEADING_RE.test(body)) {
			if (current) current.end = i;
			current = null;
			let isDay = false;
			if (dayMatch) {
				const [y, m, d] = dayMatch[1].split('-');
				const day = y + '-' + m.padStart(2, '0') + '-' + d.padStart(2, '0');
				if (isValidDay(day)) {
					isDay = true;
					if (day.startsWith(month + '-')) {
						current = { day, heading: i, end: lines.length, txns: [] };
						blocks.push(current);
					}
				}
			}
			if (!isDay && section === null && SECTION_HEADING_RE.test(body)) section = i;
			continue;
		}
		if (!current) continue;
		const txn = parseTxnBody(body, current.day);
		if (txn) current.txns.push({ line: i, txn });
	}
	return { lines, blocks, eol: crlf > lf ? '\r\n' : '\n', section };
}

function flatTxns(doc: MonthDoc): Array<{ block: DayBlock; line: number }> {
	return doc.blocks.flatMap((block) => block.txns.map((t) => ({ block, line: t.line })));
}

export function parseMonth(text: string, file: string, month: string): LocatedTxn[] {
	const doc = scan(text, month);
	const out: LocatedTxn[] = [];
	const indexByDay = new Map<string, number>();
	for (const block of doc.blocks) {
		for (const t of block.txns) {
			const index = indexByDay.get(block.day) ?? 0;
			indexByDay.set(block.day, index + 1);
			out.push({ ...t.txn, loc: { file, day: block.day, index } });
		}
	}
	return out;
}

export function serializeTxnLine(txn: Txn): string {
	const sign = txn.amount < 0 ? '-' : '';
	let line = '- ';
	if (txn.time) line += `[time:: ${txn.time}] `;
	line += `[category:: ${txn.category}] [amount:: ${sign}${formatAmount(txn.amount)}]`;
	if (txn.note) line += ' ' + txn.note;
	return line;
}

export function insertTxnLine(text: string, txn: Txn): string {
	const doc = scan(text, txn.day.slice(0, 7));
	const line = serializeTxnLine(txn);
	const blocks = doc.blocks.filter((b) => b.day === txn.day);
	const last = blocks[blocks.length - 1];
	if (last) {
		let at = last.end;
		while (at > last.heading + 1 && bodyOf(doc.lines[at - 1]).trim() === '') at--;
		const prev = doc.lines[at - 1];
		const eol = eolOf(prev);
		if (!prev.endsWith('\n')) doc.lines[at - 1] = prev + eol;
		doc.lines.splice(at, 0, line + eol);
		return doc.lines.join('');
	}
	const block = ['## ' + txn.day + doc.eol, line + doc.eol];
	const next = doc.blocks.find((b) => b.day > txn.day);
	if (next) {
		doc.lines.splice(next.heading, 0, ...block, doc.eol);
		return doc.lines.join('');
	}
	// A new day belongs to the day region: after the last day block, or before
	// the first non-day section, never after a trailing prose section.
	const lastBlock = doc.blocks[doc.blocks.length - 1];
	const at = lastBlock ? lastBlock.end : doc.section;
	if (at !== null && at < doc.lines.length) {
		doc.lines.splice(at, 0, ...block, doc.eol);
		return doc.lines.join('');
	}
	if (doc.lines.length === 0) return block.join('');
	let end = doc.lines.length;
	while (end > 0 && bodyOf(doc.lines[end - 1]).trim() === '') end--;
	const head = doc.lines.slice(0, end);
	if (head.length === 0) return block.join('');
	const tail = head[head.length - 1];
	head[head.length - 1] = bodyOf(tail) + eolOf(tail);
	head.push(doc.eol);
	return head.concat(block).join('');
}

/** Rewrite only the effective category field of txn lines whose category matches
 * one of the aliases (case-insensitive, like resolveCategory). Every other byte
 * — prose, notes, duplicate fields, line endings — stays in place. */
export function replaceCategoryName(text: string, month: string, aliases: string[], next: string): string {
	const wanted = new Set(aliases.map((name) => name.trim().toLowerCase()).filter(Boolean));
	if (wanted.size === 0) return text;
	const doc = scan(text, month);
	let changed = false;
	for (const block of doc.blocks) {
		for (const t of block.txns) {
			if (!wanted.has(t.txn.category.trim().toLowerCase())) continue;
			const raw = doc.lines[t.line];
			const body = bodyOf(raw);
			const rest = body.slice(2);
			for (const m of rest.matchAll(FIELD_RE)) {
				if (m[1] !== 'category') continue;
				const start = 2 + (m.index ?? 0);
				doc.lines[t.line] = body.slice(0, start) + `[category:: ${next}]` + body.slice(start + m[0].length) + eolOf(raw);
				changed = true;
				break;
			}
		}
	}
	return changed ? doc.lines.join('') : text;
}

/** `index` is the position among all txn lines of the month, in parseMonth order. */
export function replaceTxnLine(text: string, month: string, index: number, next: Txn): string {
	const doc = scan(text, month);
	const target = flatTxns(doc)[index];
	if (!target) return text;
	doc.lines[target.line] = serializeTxnLine(next) + eolOf(doc.lines[target.line]);
	return doc.lines.join('');
}

/** `index` is month-wide like replaceTxnLine; an emptied day loses its heading
 * only when the heading is bare: user text after the date is prose and survives. */
export function removeTxnLine(text: string, month: string, index: number): string {
	const doc = scan(text, month);
	const target = flatTxns(doc)[index];
	if (!target) return text;
	const { block, line } = target;
	doc.lines.splice(line, 1);
	if (block.txns.length === 1) {
		const headingBody = bodyOf(doc.lines[block.heading]);
		const m = DAY_HEADING_RE.exec(headingBody);
		if (m && headingBody.slice(m[0].length).trim() !== '') return doc.lines.join('');
		const end = block.end - 1;
		let content = block.heading + 1;
		while (content < end && bodyOf(doc.lines[content]).trim() === '') content++;
		// Prose survives heading removal; only blank lines go with the heading.
		doc.lines.splice(block.heading, content - block.heading);
	}
	return doc.lines.join('');
}
