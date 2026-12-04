/*
Cashbook — an Obsidian plugin for frictionless bookkeeping with
human-readable monthly markdown. Built with esbuild; see repository for source.
*/

"use strict";var t=Object.defineProperty;var l=Object.getOwnPropertyDescriptor;var m=Object.getOwnPropertyNames;var n=Object.prototype.hasOwnProperty;var c=(o,e)=>{for(var r in e)t(o,r,{get:e[r],enumerable:!0})},f=(o,e,r,a)=>{if(e&&typeof e=="object"||typeof e=="function")for(let d of m(e))!n.call(o,d)&&d!==r&&t(o,d,{get:()=>e[d],enumerable:!(a=l(e,d))||a.enumerable});return o};var p=o=>f(t({},"__esModule",{value:!0}),o);var x={};c(x,{default:()=>s});module.exports=p(x);var i=require("obsidian"),s=class extends i.Plugin{async onload(){}};
