/**
 * Option groups (a nested option list) and a dependent choice (`Select(@field_id)`): how they
 * parse, what reaches the data attributes, and that fill validation still reads the flat list.
 */
import { describe, expect, test } from 'bun:test';
import { buildHast, parseToken, slotRejection, slotValues, templateSlots, textOf } from '../src/index.ts';
import { parseOptionItem } from '../src/parser/rpg-components-registry.ts';
import { components } from './helpers.ts';

const optionsOf = (el: { properties?: Record<string, unknown> } | undefined) =>
	JSON.parse(String(el?.properties?.['data-options']));

const sheet = (body: string) => `## Identity (#identity)\n\n${body}`;

const SPECIALTY = sheet(`Profession: Select

- Artist - Creative people.
- Enforcer – Lawkeepers.

Specialty: Select(@identity__profession)

- Artist
  - Hull Painter
  - *Maidy Row Balladeer
- Enforcer | enforcer
  - Zapti Constable
- Drifter
`);

async function specialty() {
	const tree = await buildHast(SPECIALTY);
	return components(tree).find((c) => c.properties?.['data-label'] === 'Specialty');
}

describe('nested list → option groups', () => {
	test('a top-level item with children is a heading; its children are the options', async () => {
		expect(optionsOf(await specialty())).toEqual([
			{ label: 'Hull Painter', group: { label: 'Artist' } },
			{ label: 'Maidy Row Balladeer', default: true, group: { label: 'Artist' } },
			{ label: 'Zapti Constable', group: { label: 'Enforcer', value: 'enforcer' } },
			{ label: 'Drifter' }
		]);
	});

	test('a star inside a group sets the default', async () => {
		expect((await specialty())?.properties?.['data-defaultValue']).toBe('Maidy Row Balladeer');
	});

	test('every choice type reads groups', async () => {
		for (const type of ['Radio', 'MultiSelect', 'Checklist']) {
			const tree = await buildHast(sheet(`Pick: ${type}\n\n- A\n  - One\n- Two\n`));
			expect(optionsOf(components(tree)[0])).toEqual([{ label: 'One', group: { label: 'A' } }, { label: 'Two' }]);
		}
	});

	test('a list under a non-choice component is not read as options', async () => {
		const tree = await buildHast(sheet('Name: Text\n\n- A\n  - One\n'));
		const [name] = components(tree);
		expect(name?.properties?.['data-options']).toBeUndefined();
		expect(tree.children.length).toBeGreaterThan(0);
		expect(textOf(tree as never)).toContain('One');
	});
});

describe('@field dependency', () => {
	test('`@id` is the dependency, never a default', () => {
		const config = parseToken('Specialty: Select(@identity__profession)');
		expect(config).toMatchObject({ type: 'Select', dependsOn: 'identity__profession', options: [] });
		expect(config?.defaultValue).toBeUndefined();
	});

	test('`@id` beside a bracket list, a default and a source', () => {
		expect(parseToken('S: Select([A, *B], @x__y)')).toMatchObject({ dependsOn: 'x__y', defaultValue: 'B' });
		expect(parseToken('S: Select(@x__y, [A, B])')).toMatchObject({ dependsOn: 'x__y', options: [{ label: 'A' }, { label: 'B' }] });
		expect(parseToken('S: Select(A, @x__y)')).toMatchObject({ dependsOn: 'x__y', defaultValue: 'A' });
		expect(parseToken('S: Select(#paths, @x__y)')).toMatchObject({ dependsOn: 'x__y', source: 'paths' });
		expect(parseToken('S: Select(@x__y, #paths)')).toMatchObject({ dependsOn: 'x__y', source: 'paths' });
	});

	test('`@id` together with list options reaches the data attributes and the placeholder', async () => {
		const el = await specialty();
		expect(el?.properties?.['data-dependsOn']).toBe('identity__profession');
		expect(textOf(el!)).toContain('@identity__profession');
		// The rebuilt line parses back to the same dependency and options.
		const placeholder = textOf(el!).slice('Specialty'.length);
		const reparsed = parseToken(placeholder);
		expect(reparsed?.dependsOn).toBe('identity__profession');
		expect(reparsed?.options?.map((o: { label: string }) => o.label)).toEqual([
			'Hull Painter',
			'Maidy Row Balladeer',
			'Zapti Constable',
			'Drifter'
		]);
	});

	test('a component that is not a choice keeps `@x` as its default', () => {
		expect(parseToken('Handle: Text(@someone)')).toMatchObject({ defaultValue: '@someone' });
		expect(parseToken('Handle: Text(@someone)')?.dependsOn).toBeUndefined();
	});
});

test('en dash splits a description', () => {
	expect(parseOptionItem('Enforcer – Lawkeepers.')).toEqual({ label: 'Enforcer', description: 'Lawkeepers.' });
	expect(parseOptionItem('1–3')).toEqual({ label: '1–3' });
});

test('fill accepts grouped values', async () => {
	const tree = await buildHast(SPECIALTY);
	const slot = templateSlots(tree).find((s) => s.label === 'Specialty')!;
	expect(slotValues(slot)).toEqual(['Hull Painter', 'Maidy Row Balladeer', 'Zapti Constable', 'Drifter']);
	expect(slotRejection(slot, 'Zapti Constable')).toBeUndefined();
	// A group heading is not a value.
	expect(slotRejection(slot, 'Artist')).toBeDefined();
});
