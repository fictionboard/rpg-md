/**
 * Heading slugs and element text, shared by section wrapping, Fountain scenes and the fill
 * addresser. `fill.ts` must slug a heading exactly as `rehype-sections.ts` does, or a fill's
 * heading path stops matching the section it was written for - so there is one `toSlug`.
 * Not a general slugify: it knows RPG-MD's heading metadata brackets (`headingMeta`).
 */
import type { Nodes } from 'hast';

const ID_BRACKET = /\(#([^)]+)\)/;
const BRACKET = /\(([^)]*)\)/g;
/** A bracket token: runs of non-space, a `"…"` run kept whole (`@class="Pop Star"`). */
const TOKEN = /(?:[^\s"]+|"[^"]*"?)+/g;
const ID_TOKEN = /^#\S+$/;
const CLASS_TOKEN = /^\.[\w-]+$/;
const ROLE_TOKEN = /^@([\w-]+)$/;
const CONDITION_TOKEN = /^@([\w-]+(?:\.[\w-]+)*)=(.+)$/;
const OPTION_TOKEN = /^(\w[\w-]*)=/;

/** `@field=value` in a heading bracket: the section shows only while the field holds the value. */
export interface HeadingCondition {
	/** The field reference without its `@` - `class`, or dotted `health.current`. */
	ref: string;
	/** As written, surrounding double quotes off. Comparing (case-folded or not) is the app's. */
	value: string;
}

/** What one heading's metadata brackets say, every bracket merged in order. */
export interface HeadingMeta {
	/** The first `#id` token's id, `#` off. */
	id?: string;
	/** `.class` tokens, `.` off. */
	classes: string[];
	roles: string[];
	conditions: HeadingCondition[];
	/** `key=value` options; a later key wins. */
	attrs: Record<string, string>;
}

const unquote = (v: string): string => (/^"[^"]*"$/.test(v) ? v.slice(1, -1) : v);

/**
 * One bracket's inside as metadata, or `null` when any token is none of the kinds: `#id`,
 * `.class`, `@role`, `@field=value` (a condition) or `key=value` (an option), in any order.
 * An unquoted option's value runs on over the tokens after it that are none of those kinds, so
 * it may hold spaces and commas (`with=letterbox, gap:fade`) - `(@dex - 10)` has no option to
 * run on from, so it stays text.
 */
function parseBracket(inner: string): HeadingMeta | null {
	const meta: HeadingMeta = { classes: [], roles: [], conditions: [], attrs: {} };
	// The option whose unquoted value is still open: its key and where the value starts.
	let openKey: string | null = null;
	let openFrom = 0;
	const close = (to: number) => {
		if (openKey !== null) meta.attrs[openKey] = unquote(inner.slice(openFrom, to).trim());
		openKey = null;
	};
	let any = false;
	for (const m of inner.matchAll(TOKEN)) {
		const t = m[0];
		const at = m.index!;
		const cond = CONDITION_TOKEN.exec(t);
		const opt = OPTION_TOKEN.exec(t);
		if (!ID_TOKEN.test(t) && !CLASS_TOKEN.test(t) && !ROLE_TOKEN.test(t) && !cond && !opt) {
			if (openKey === null) return null;
			continue; // runs on into the open option's value
		}
		close(at);
		any = true;
		if (ID_TOKEN.test(t)) meta.id ??= t.slice(1);
		else if (CLASS_TOKEN.test(t)) meta.classes.push(t.slice(1));
		else if (ROLE_TOKEN.test(t)) meta.roles.push(t.slice(1));
		else if (cond) {
			const value = unquote(cond[2]!);
			if (!value) return null;
			meta.conditions.push({ ref: cond[1]!, value });
		} else if (opt) {
			openKey = opt[1]!;
			openFrom = at + opt[0].length;
			// A quoted value is whole: nothing runs on after it.
			if (/^"[^"]*"$/.test(t.slice(opt[0].length))) close(at + t.length);
		}
	}
	close(inner.length);
	return any ? meta : null;
}

/**
 * Every metadata bracket of a heading's text, merged - `(#id .class @role @field=value
 * key=value)`, typed by prefix, in any order and over any number of brackets. A bracket with
 * any other token (`(@dex - 10)`, `(manual, per item)`) is text and adds nothing.
 */
export function headingMeta(text: string): HeadingMeta {
	const out: HeadingMeta = { classes: [], roles: [], conditions: [], attrs: {} };
	for (const [, inner] of text.matchAll(BRACKET)) {
		const meta = parseBracket(inner!);
		if (!meta) continue;
		out.id ??= meta.id;
		out.classes.push(...meta.classes);
		out.roles.push(...meta.roles);
		out.conditions.push(...meta.conditions);
		Object.assign(out.attrs, meta.attrs);
	}
	return out;
}

/**
 * A metadata bracket's `#id` replaces the text; otherwise everything from the first `(` is
 * cut - metadata or not, as it always was, so no slug moves. A `(#…` bracket that is not
 * metadata by the token rule still gives its first token, as before the rule existed.
 */
export function toSlug(text: string): string {
	const paren = text.indexOf('(');
	const id = text.includes('(') ? headingMeta(text).id : undefined;
	const source =
		id ??
		(text.includes('(#')
			? (ID_BRACKET.exec(text)?.[1]?.trim().split(/\s+/)[0] ?? '')
			: paren > -1
				? text.slice(0, paren)
				: text);
	return source
		.trim()
		.toLowerCase()
		.replace(/[^\w ]+/g, '')
		.replace(/\s/g, '_')
		.replace(/_+/g, '_')
		.replace(/^_|_$/g, '');
}

/**
 * The `key=value` options of every metadata bracket - `(#open hold=4)`, `(pick=3)`,
 * `(.wide pick=2)`, `(@class=android pick=1)`. Read by fictionboard as a slide's shot
 * overrides and a guide group's `pick`. An unquoted value runs to the next token of a
 * metadata kind or the `)`, so it may hold spaces and commas (`with=letterbox, gap:fade`);
 * a `"…"` value is unquoted. No value can hold `)`.
 */
export function headingAttrs(text: string): Record<string, string> {
	return headingMeta(text).attrs;
}

/**
 * The `@role` tokens in a heading's metadata brackets - `(@narrator)`, `(#rolls @narrator
 * @player)`, `(.wide @player)`. `@field=value` is a condition, never a role
 * (`headingConditions`). A formula like `(@dex - 10)` is not a metadata bracket, so it stays
 * text. Any role string is accepted; the app decides which exist (`filterRoles`).
 */
export function headingRoles(text: string): string[] {
	return headingMeta(text).roles;
}

/**
 * The `@field=value` conditions in a heading's metadata brackets: `(@class=android)` →
 * `[{ ref: 'class', value: 'android' }]`; a ref may be dotted (`@health.current=3`) and a value
 * quoted (`@class="Pop Star"`). Several conditions all have to hold (AND) - there is no OR;
 * write one section per case. rpg-md only reads them; what hides is the app's.
 */
export function headingConditions(text: string): HeadingCondition[] {
	return headingMeta(text).conditions;
}

/** Per-document duplicate counter: the first `a` stays `a`, then `a_1`, `a_2`. */
export function uniqueSlugs(): (slug: string) => string {
	const seen = new Map<string, number>();
	return (slug) => {
		const count = seen.get(slug) ?? 0;
		seen.set(slug, count + 1);
		return count === 0 ? slug : `${slug}_${count}`;
	};
}

/** Concatenated text of every descendant text node. */
export function textOf(node: Nodes): string {
	if (node.type === 'text') return node.value;
	return 'children' in node ? node.children.map(textOf).join('') : '';
}
