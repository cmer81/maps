import { render } from 'svelte/server';

import { createHash } from 'node:crypto';
import { afterEach, expect, test, vi } from 'vitest';

import { stormIdentities } from '../../../vite.config';
import StormConeLegend from '../components/weather-ai/storm-cone-legend.svelte';
import StormReadout from '../components/weather-ai/storm-readout.svelte';
import * as cones from '../weather-ai/storm-cones';
import * as staging from '../weather-ai/storm-staging';
import {
	type StormRun,
	frame,
	mention,
	readStorms,
	stormLabel,
	stormSelection
} from '../weather-ai/storms';

afterEach(() => vi.unstubAllEnvs());
afterEach(() => vi.unstubAllGlobals());
afterEach(() => vi.restoreAllMocks());

const init_time = '2026-11-12T00:00:00Z';
const common = {
	run_id: 'wn2-oper-20261112T000000Z-0123456789ab',
	snapshot_id: 'wn2-input-set-sha256-0123456789ab' + 'c'.repeat(52),
	init_time,
	member_count: 3,
	member_seeds: [20260822, 20260823, 20260824],
	step_hours: 6,
	maximum_lead_hours: 72,
	experimental: true,
	public_delivery_allowed: false,
	alert_authority: false,
	mention,
	domain: { lat_min: 25, lat_max: 72, lon_min: -45, lon_max: 40 },
	official_reference: {
		label: 'Vigilance météorologique de Météo-France',
		url: 'https://vigilance.meteofrance.fr/'
	}
};
const prefix = 's3://wai-gold/products/run_date=2026-11-12/run_id=' + common.run_id;
const windUri = prefix + '/product_id=europe-strong-wind-members/part-0.json';

function system() {
	const members = common.member_seeds.map((seed, member) => ({
		member,
		seed,
		end_reason: 'lost',
		track: Array.from({ length: member === 2 ? 1 : 2 }, (_, i) => ({
			lead_hours: i * 6,
			valid_time: i ? '2026-11-12T06:00:00Z' : init_time,
			lat: 48,
			lon: -4 + i,
			mslp_min_hpa: 981,
			max_wind10_kmh: i ? 90 : null,
			deepening_24h_hpa: null,
			structure_label: i ? 'extratropical' : null
		}))
	}));
	return {
		storm_id: 'wai-etc:2026111200:1',
		public_term: 'dépression',
		official_name: null as null | { name: string; named_by: string; reference: string },
		cone: { available: false, reason: 'no_qualified_extratropical_table' },
		members,
		presence: [
			{ lead_hours: 0, members: 3 },
			{ lead_hours: 6, members: 2 }
		]
	};
}
const base = {
	...common,
	system_family: 'midlatitude_storm',
	product_id: 'europe-storm-tracks',
	schema_version: 'storm-tracks-product/1.1.0',
	storms: [] as ReturnType<typeof system>[]
};
function wind() {
	const leads = Array.from({ length: 12 }, (_, i) => ({
		lead_hours: 6 * (i + 1),
		valid_time: new Date(Date.parse(init_time) + 21600000 * (i + 1))
			.toISOString()
			.replace('.000', ''),
		members_available: 3,
		members_above: { 60: Array(4128).fill(0), 80: Array(4128).fill(0), 100: Array(4128).fill(0) }
	}));
	leads[11].members_above[60][0] = 2;
	return {
		...common,
		product_id: 'europe-strong-wind-members',
		schema_version: 'storm-strong-wind-product/1.0.0',
		variable: '10m_wind_speed',
		thresholds_kmh: [60, 80, 100],
		grid: {
			lat_first: 25,
			lon_first: -45,
			nlat: 48,
			nlon: 86,
			lat_last: 72,
			lon_last: 40,
			order: 'lat_major_ascending',
			resolution_deg: 1
		},
		leads
	};
}
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const sources = {
	run_id: common.run_id,
	snapshot_id: common.snapshot_id,
	init_time_utc: init_time,
	'input.nc': sha('input'),
	members: common.member_seeds.map((seed, i) => ({
		run_id: common.run_id + (i ? '-m' + i : ''),
		seed,
		'raw_forecast.npz': sha('raw' + i),
		'run.json': sha('run' + i)
	}))
};
function products(storms: ReturnType<typeof system>[] = []) {
	const w = wind();
	return {
		w,
		t: {
			...base,
			storms,
			strong_wind: {
				available: true,
				uri: windUri,
				sha256: sha(JSON.stringify(w)),
				product_id: w.product_id,
				schema_version: w.schema_version
			}
		}
	};
}
function files({ t, w } = products()) {
	const windText = JSON.stringify(w);
	const tracksText = JSON.stringify(t);
	const windHash = sha(windText),
		tracksHash = sha(tracksText);
	const report = {
		public_delivery_allowed: false,
		sources: structuredClone(sources),
		run_id: common.run_id,
		snapshot_id: common.snapshot_id,
		init_time,
		systems: t.storms.length,
		sha256: { 'storms.json': tracksHash, 'wind.json': windHash, 'seeds.json': sha('seeds') },
		members_at_72h: Object.fromEntries(t.storms.map((storm) => [storm.storm_id, 0]))
	};
	const receipt = {
		public_delivery_allowed: false,
		mention,
		sources,
		wind: { uri: windUri, sha256: windHash },
		catalog_preview: {
			schema_version: '1.0.0',
			catalog_id: 'storms-catalog-' + common.run_id,
			catalog_uri: prefix + '/storms-catalog.json',
			run_id: common.run_id,
			run_date: '2026-11-12',
			published_at: '2026-11-12T03:12:34Z',
			experimental: true,
			products: [
				{
					product_id: 'europe-storm-tracks',
					run_id: common.run_id,
					snapshot_id: common.snapshot_id,
					valid_time: init_time,
					uri: prefix + '/product_id=europe-storm-tracks/storms.json',
					sha256: tracksHash,
					lineage_uri:
						's3://wai-bronze/run-manifests/run_date=2026-11-12/' + common.run_id + '.json',
					license_notice: 'Licence de la recette synthétique',
					attribution: 'Weather AI',
					experimental: true
				}
			]
		}
	};
	const tracks = new File([tracksText], 'storms.json');
	return {
		report,
		receipt,
		cpu: () => [
			tracks,
			new File([windText], 'wind.json'),
			new File([JSON.stringify(report)], 'report.json')
		],
		gold: () => [
			tracks,
			new File([windText], 'part-0.json'),
			new File([JSON.stringify(receipt)], common.run_id + '.private.json')
		]
	};
}
// Données fictives, sans bulletin réel. La table relue de Weather AI est vide.
const fictional = {
	storm_id: system().storm_id,
	official_name: { name: 'Fictif', named_by: 'AEMET', reference: 'TEST FICTIF' },
	public_term: 'tempête'
};
const former = {
	storm_id: 'ecmwf-tf:2026:99Z',
	official_name: { ...fictional.official_name, named_by: 'Agence fictive' },
	public_term: 'dépression'
};
const annual = 'storm-tracks-product/1.2.0';
const projected = JSON.stringify({
	[fictional.storm_id]: fictional,
	'wai-etc:2026111200:2': former
});

test('seule la projection vide est épinglée et aucune identité ne passe au build', async () => {
	expect(stormIdentities('serve', 'development')).toBe('{}');
	expect(stormIdentities('build', 'development', projected)).toBe('{}');
	expect(stormIdentities('build', 'production', projected)).toBe('{}');
	const refused = stormIdentities('serve', 'development', projected);
	expect(refused).toBe('null');
	vi.stubEnv('WAI_STORM_IDENTITIES', refused);
	await expect(
		readStorms(files(products([{ ...system(), ...fictional }])).gold())
	).rejects.toThrow();
});

test('sans rattachement relu, ni le nom ni une identité d’agence ne font foi', async () => {
	for (const identity of [
		fictional,
		former,
		{ ...former, official_name: null },
		{ storm_id: 'atcf:TEST' }
	]) {
		const pair = products([{ ...system(), ...identity }]);
		if (identity.storm_id === former.storm_id) pair.t.schema_version = annual;
		await expect(readStorms(files(pair).cpu())).rejects.toThrow();
	}
	const pair = products([system()]);
	pair.t.schema_version = annual;
	await expect(readStorms(files(pair).gold())).rejects.toThrow();
	expect(stormLabel(system(), 0)).toEqual('Dépression 1');
});
test('recette fictive mixte, version annuelle et vocabulaire de l’ADR pour CPU et Gold', async () => {
	vi.stubEnv('WAI_STORM_IDENTITIES', projected);
	const pair = products([
		{ ...system(), ...former },
		{ ...system(), ...fictional }
	]);
	await expect(readStorms(files(pair).cpu())).rejects.toThrow();
	pair.t.schema_version = annual;
	const data = files(pair);
	for (const group of [data.cpu(), data.gold()]) {
		const run = await readStorms(group);
		expect(run.storms.map(stormLabel)).toEqual(['Dépression, ex-Fictif', 'Tempête Fictif']);
	}
	vi.stubEnv('WAI_STORM_STAGING', 'true');
	await expect(readStorms(data.gold())).rejects.toThrow();
});
test('les anciens identifiants d’agence fictifs restent en 1.1.0', async () => {
	for (const storm_id of ['atcf:TEST', 'ecmwf-tf:TEST']) {
		const identity = { ...former, storm_id };
		vi.stubEnv('WAI_STORM_IDENTITIES', JSON.stringify({ [system().storm_id]: identity }));
		const pair = products([{ ...system(), ...identity }]);
		expect((await readStorms(files(pair).gold())).storms[0]).toMatchObject(identity);
		pair.t.schema_version = annual;
		await expect(readStorms(files(pair).gold())).rejects.toThrow();
	}
});
test('un rattachement fictif exige l’identité intégrale, sans retour à l’identifiant interne', async () => {
	vi.stubEnv('WAI_STORM_IDENTITIES', projected);
	const named = { ...system(), ...fictional };
	expect((await readStorms(files(products([named])).cpu())).storms[0]).toEqual(named);
	for (const mismatch of [
		system(),
		{ ...system(), storm_id: 'wai-etc:2026111200:2' },
		{ ...named, public_term: 'dépression' },
		{ ...named, storm_id: 'wai-etc:2026111200:3' },
		...[
			{ name: 'Autre' },
			{ named_by: 'IPMA' },
			{ reference: 'AUTRE TEST' },
			{ extra: 'fictif' }
		].map((edit) => ({ ...named, official_name: { ...named.official_name, ...edit } }))
	])
		await expect(readStorms(files(products([mismatch])).gold())).rejects.toThrow();
});

test('rejoue les deux sorties privées, même sans dépression à 72 h', async () => {
	const data = files();
	for (const group of [data.cpu(), data.gold()]) {
		const run = await readStorms(group);
		expect(frame(run, 72, 60).features[0]).toMatchObject({
			properties: { count: 2 },
			geometry: {
				coordinates: [
					[
						[-45.5, 24.5],
						[-44.5, 24.5],
						[-44.5, 25.5],
						[-45.5, 25.5],
						[-45.5, 24.5]
					]
				]
			}
		});
		expect(frame(run, 72, 80).features).toHaveLength(0);
		expect(frame(run, 78, 60).features).toEqual([]);
	}
});
test('les membres perdus sortent du décompte, le dénominateur reste trois', async () => {
	const run = await readStorms(files(products([system()])).cpu());
	expect(frame(run, 6, 80).features.filter((f) => f.geometry.type === 'Point')).toHaveLength(2);
	expect(run.storms[0].members).toHaveLength(3);
});
function readout(run: StormRun, hour: number, threshold = 80) {
	const html = render(StormReadout, { props: { run, hour, threshold } }).body;
	return {
		html,
		text: html
			.replace(/<[^>]+>/g, ' ')
			.replace(/\s+/g, ' ')
			.trim()
	};
}
test('les effectifs sont accessibles au clavier, même agrandis, et le dernier centre conserve le focus', async () => {
	const run = await readStorms(files(products([system()])).cpu());
	const { html } = readout(run, 6);
	const regions = html.match(/<div\b[^>]*role="region"[^>]*>/g) ?? [];
	expect(regions).toHaveLength(2);
	for (const region of regions) expect(region).toContain('tabindex="0"');
	expect(regions[0]).toContain('aria-label="Effectifs du vent"');
	expect(regions[1]).toContain('aria-label="Suivi des centres · Dépression 1"');
	const buttons = html.match(/<button\b[^>]*>/g) ?? [];
	expect(buttons).toHaveLength(2);
	for (const button of buttons) {
		expect(button).toContain('aria-disabled="true"');
		expect(button).not.toMatch(/\sdisabled\b/);
	}
	expect(readout(run, 12).html).not.toContain('aria-disabled="true"');
});

test('la recette distingue les fins de piste et les douze effectifs sans prolonger le dernier centre', async () => {
	const storm = system();
	storm.members[0].track.push({
		...storm.members[0].track[1],
		lead_hours: 12,
		valid_time: '2026-11-12T12:00:00Z'
	});
	storm.members[0].end_reason = 'filled';
	storm.members[2].end_reason = 'left_domain';
	storm.presence.push({ lead_hours: 12, members: 1 });
	const run = await readStorms(files(products([storm])).cpu());
	const { html, text } = readout(run, 12);
	expect(text).toContain('1 membre sur 3');
	expect(text).toContain('Deux membres au moins sont nécessaires pour un cône');
	expect(text).not.toContain('Le creux se comble');
	expect(text).toContain('Centre perdu');
	expect(text).toContain('Limite du domaine');
	expect(text).toContain('À l’analyse uniquement');
	expect(html).toContain('aria-label="Dernier centre à +6 h pour M1 · Dépression 1"');
	expect(html).not.toContain('Dernier centre à +0 h');
	expect(text).toContain('2 1 0 0 0 0 0 0 0 0 0 0');
	expect(text).not.toContain('Niveau 0,68');
	expect(readout(run, 6).text).toContain('2 membres sur 3');
	expect(readout(run, 18).text).toContain('Le creux se comble');
	expect(readout(run, 18).text).toContain('Aucun centre suivi');
});
test.each([
	['lost', 'Centre perdu'],
	['filled', 'Le creux se comble'],
	['left_domain', 'Limite du domaine']
])(
	'le motif %s apparaît au premier pas sans centre, six heures après le dernier point',
	async (reason, label) => {
		const storm = system();
		storm.members[2].track.push({ ...storm.members[0].track[1] });
		storm.presence[1].members = 3;
		for (const member of storm.members) member.end_reason = reason;
		const run = await readStorms(files(products([storm])).cpu());
		expect(readout(run, 6).text).not.toContain(label);
		expect(readout(run, 12).text).toContain(label);
	}
);
test('les effectifs du vent restent indépendants des trajectoires et du seuil précédent', async () => {
	const run = await readStorms(files().gold());
	const { text } = readout(run, 72, 60);
	expect(text).toContain('Aucune dépression retenue');
	expect(text).toContain('Vent disponible pour les 3 membres');
	expect(text).toContain('4 127 0 1 0');
	expect(text).not.toContain('Aucune maille');
	expect(readout(run, 72, 80).text).toContain('Aucune maille');
	expect(readout(run, 66, 60).text).toContain('Aucune maille');
});
test('une piste complète conserve son centre et ses mesures à la dernière échéance', async () => {
	const run = await readStorms(files(products([system()])).cpu());
	const storm = run.storms[0];
	const member = storm.members[0];
	member.end_reason = 'end_of_fields';
	for (const { lead_hours, valid_time } of run.leads.slice(1)) {
		member.track.push({
			...member.track[1],
			lead_hours,
			valid_time,
			deepening_24h_hpa: lead_hours >= 24 ? 0 : null
		});
		storm.presence.push({ lead_hours, members: 1 });
	}
	expect(readout(run, 66).text).not.toContain('Fin de la prévision');
	const { text } = readout(run, 72);
	expect(text).toContain('Centre à 48° N · 3° O');
	expect(text).toContain('Creusement en 24 h · 0 hPa');
	expect(text).toContain('Dernier centre à +72 h Fin de la prévision');
	expect(text.match(/Suivi terminé/g)).toHaveLength(2);
});
test('refuse la paire sans reçu, les doublons et les fichiers de deux recettes', async () => {
	const d = files(),
		cpu = d.cpu(),
		gold = d.gold();
	for (const selection of [
		cpu.slice(0, 2),
		gold.slice(0, 2),
		[cpu[0], cpu[0], cpu[2]],
		[gold[0], gold[1], cpu[2]],
		[...cpu, gold[2]]
	])
		await expect(readStorms(selection)).rejects.toThrow();
});

// Reçu fictif au format de scripts/storms/gold_job.py::_deposit, sans accès à GitHub ou au lac.
function arc(pair = products([system()])) {
	vi.stubGlobal('location', new URL('http://127.0.0.1:5173/?storm-preview'));
	const d = files(pair);
	const [tracks, grid] = d.gold();
	const receipt = {
		schema: 'private-storm-deposit/1',
		status: 'verified',
		public_delivery_allowed: false,
		source_run_id: 40,
		source_run_attempt: 2,
		source_commit: 'a'.repeat(40),
		source_sha256: sha('archive source fictive'),
		rehearsal_run_id: 41,
		rehearsal_run_attempt: 1,
		rehearsal_commit: 'a'.repeat(40),
		rehearsal_sha256: sha('recette fictive'),
		cycle: init_time,
		object_count: 7,
		bytes_verified: 1200000000,
		members: 3,
		systems: pair.t.storms.length,
		wind_leads: 12,
		wind_sha256: d.report.sha256['wind.json'],
		tracks_sha256: d.report.sha256['storms.json'],
		wind_version_sha256: sha('version fictive du vent'),
		tracks_version_sha256: sha('version fictive des pistes')
	};
	const group = (text = JSON.stringify(receipt)) => [
		tracks,
		grid,
		new File([text], 'storm-gold-check.json')
	];
	return { receipt, group };
}
test('lit le reçu de dépôt ARC uniquement sur la boucle locale en développement, sans requête', async () => {
	const network = vi.fn();
	vi.stubGlobal('fetch', network);
	const { group, receipt } = arc();
	// Comme json.dump(sort_keys=True) dans le producteur, séparateurs avec espaces.
	const text = JSON.stringify(receipt, Object.keys(receipt).sort())
		.replaceAll('":', '": ')
		.replaceAll(',', ', ');
	for (const host of ['127.0.0.1', 'localhost', '[::1]']) {
		vi.stubGlobal('location', new URL('http://' + host + ':5173/?storm-preview'));
		const run = await readStorms(group(text).reverse());
		expect(run.withTable).toBe(false);
		expect(run.storms).toHaveLength(1);
	}
	expect((await readStorms(arc(products()).group())).storms).toHaveLength(0);
	expect(network).not.toHaveBeenCalled();
	vi.stubGlobal('location', new URL('https://localhost.example.org/?storm-preview'));
	await expect(readStorms(group())).rejects.toThrow();
	vi.stubGlobal('location', new URL('http://localhost:5173/?storm-preview'));
	vi.spyOn(staging, 'syntheticProducts').mockReturnValue(true);
	vi.stubEnv('WAI_STORM_STAGING', 'true');
	await expect(readStorms(group())).rejects.toThrow();
	vi.stubEnv('WAI_STORM_STAGING', '');
	vi.stubEnv('DEV', false);
	await expect(readStorms(group())).rejects.toThrow();
});
test('le reçu ARC exige les 21 champs exacts, les deux produits intacts et leurs effectifs', async () => {
	const { group, receipt } = arc();
	for (const change of [
		{ schema: 'private-storm-deposit/2' },
		{ status: 'pending' },
		{ public_delivery_allowed: true },
		{ cycle: '2026-11-12T06:00:00Z' },
		{ members: 2 },
		{ object_count: 6 },
		{ wind_leads: 11 },
		{ systems: true },
		{ systems: 0 },
		{ bytes_verified: 0 },
		{ bytes_verified: 2 ** 31 },
		{ source_run_id: -1 },
		{ rehearsal_run_id: receipt.source_run_id },
		{ source_run_attempt: '2' },
		{ rehearsal_run_attempt: false },
		{ source_commit: 'g'.repeat(40) },
		{ rehearsal_commit: 1 },
		{ source_sha256: null },
		{ rehearsal_sha256: 'abc' },
		{ tracks_version_sha256: 'v1' },
		{ wind_version_sha256: undefined },
		{ tracks_sha256: sha('autres pistes') },
		{ wind_sha256: sha('autre grille') },
		{ unexpected: 'extra' }
	]) {
		await expect(readStorms(group(JSON.stringify({ ...receipt, ...change })))).rejects.toThrow();
	}
	await expect(
		readStorms(group('{"status":"error",' + JSON.stringify(receipt).slice(1)))
	).rejects.toThrow();
	for (const i of [0, 1]) {
		const edited = group();
		edited[i] = new File([edited[i], '\n'], edited[i].name);
		await expect(readStorms(edited)).rejects.toThrow();
	}
});
test.each(['2026111212', '2026111218', '2026023000', '2026111103', '1939123118'])(
	'refuse une identité née après le cycle ou à une date impossible, même avec les SHA du reçu (%s)',
	async (origin) => {
		const pair = products([{ ...system(), storm_id: 'wai-etc:' + origin + ':1' }]);
		const d = files(pair);
		for (const group of [d.cpu(), d.gold(), arc(pair).group()])
			await expect(readStorms(group)).rejects.toThrow();
	}
);

test('le rattachement fictif à une agence ne masque pas une identité d’origine future', async () => {
	vi.stubEnv('WAI_STORM_IDENTITIES', JSON.stringify({ 'wai-etc:2026111218:1': former }));
	const pair = products([{ ...system(), ...former }]);
	pair.t.schema_version = annual;
	await expect(readStorms(arc(pair).group())).rejects.toThrow();
});

test.each([12, 18])(
	'accepte une identité conservée après %i h, jamais le vent de l’autre cycle',
	async (gap) => {
		const old = products([system()]);
		const next = products([system()]);
		const valid = (lead: number) =>
			new Date(Date.parse(init_time) + (gap + lead) * 3600000).toISOString().replace('.000', '');
		const run = common.run_id.replace('T000000', 'T' + gap + '0000');
		for (const product of [next.t, next.w]) {
			product.init_time = valid(0);
			product.run_id = run;
		}
		for (const m of next.t.storms[0].members)
			for (const p of m.track) p.valid_time = valid(p.lead_hours);
		for (const l of next.w.leads) l.valid_time = valid(l.lead_hours);
		for (const threshold of [60, 80] as const) next.w.leads[0].members_above[threshold][0] = 2;
		next.t.strong_wind.uri = windUri.replace(common.run_id, run);
		next.t.strong_wind.sha256 = sha(JSON.stringify(next.w));
		const { group, receipt } = arc(next);
		const show = vi.fn();
		const selection = stormSelection(show);
		await selection.open(files(old).cpu());
		const commonTime = show.mock.lastCall?.[0].leads[gap / 6].valid_time;
		await selection.open(group(JSON.stringify({ ...receipt, cycle: valid(0) })));
		const current: StormRun = show.mock.lastCall?.[0];
		expect(current.init).toBe(valid(0));
		expect(current.leads[0].valid_time).toBe(commonTime);
		expect(current.storms[0].storm_id).toBe(old.t.storms[0].storm_id);
		expect(frame(current, 6, 80).features.map((f) => f.geometry.type)).toContain('Polygon');
		// Le reçu et les deux empreintes concordent, mais le vent appartient au cycle suivant.
		old.t.strong_wind.sha256 = next.t.strong_wind.sha256;
		await selection.open(arc({ t: old.t, w: next.w }).group());
		expect(show).toHaveBeenLastCalledWith(undefined, 'error');
		selection.clear();
		expect(show).toHaveBeenLastCalledWith(undefined, 'idle');
	}
);

test('le dépôt ARC ne remplace ni un bilan CPU ni un miroir et refuse tout rejeu de cônes', async () => {
	const [tracks, grid, proof] = arc().group();
	await expect(readStorms([tracks, new File([grid], 'wind.json'), proof])).rejects.toThrow();
	await expect(
		readStorms([tracks, grid, new File([proof], common.run_id + '.private.json')])
	).rejects.toThrow();
	const c = coneCase();
	c.review();
	const group = arc(products([c.s])).group();
	await expect(readStorms(group)).rejects.toThrow();
	await expect(readStorms([...group, c.group()[3]])).rejects.toThrow();
});
test('vérifie les deux empreintes sur les octets originaux avant affichage', async () => {
	const data = files();
	for (const group of [data.cpu(), data.gold()])
		for (const i of [0, 1]) {
			const edited = group.slice();
			edited[i] = new File([group[i], '\n'], group[i].name);
			await expect(readStorms(edited)).rejects.toThrow();
		}
});
test('refuse un rapport incompatible ou des empreintes sources dupliquées', async () => {
	for (const change of [
		(d: ReturnType<typeof files>) => (d.report.members_at_72h[system().storm_id] = 1),
		(d: ReturnType<typeof files>) => (d.report.sources.snapshot_id = 'autre'),
		(d: ReturnType<typeof files>) =>
			(d.report.sources.members[1]['run.json'] = d.report.sources.members[2]['run.json']),
		(d: ReturnType<typeof files>) => (d.report.sources.members[1]['raw_forecast.npz'] = ''),
		(d: ReturnType<typeof files>) => (d.report.sources.members[1].seed = 20260822),
		(d: ReturnType<typeof files>) => d.report.sources.members.pop(),
		(d: ReturnType<typeof files>) => (d.report.public_delivery_allowed = true),
		(d: ReturnType<typeof files>) => (d.report.sha256['wind.json'] = '0'.repeat(64))
	]) {
		const d = files(products([system()]));
		change(d);
		await expect(readStorms(d.cpu())).rejects.toThrow();
	}
});
test('refuse un mélange de cycles et une entrée ambiguë du miroir Gold', async () => {
	type Catalog = ReturnType<typeof files>['receipt']['catalog_preview'];
	for (const change of [
		(c: Catalog) => (c.run_date = '2026-11-13'),
		(c: Catalog) => (c.published_at = '2026-11-13'),
		(c: Catalog) => (c.published_at = '2026-11-31T02:00:00Z'),
		(c: Catalog) => (c.published_at = '2026-11-11T00:00:00Z'),
		(c: Catalog) => c.products.push(c.products[0]),
		(c: Catalog) => (c.products[0].snapshot_id = 'autre'),
		(c: Catalog) => (c.products[0].uri += '?autre'),
		(c: Catalog) => (c.products[0].valid_time = '2026-11-12T06:00:00Z'),
		(c: Catalog) => (c.products[0].sha256 = '0'.repeat(64))
	]) {
		const d = files();
		change(d.receipt.catalog_preview);
		await expect(readStorms(d.gold())).rejects.toThrow();
	}
});
test('refuse des produits incohérents même si les empreintes des fichiers concordent', async () => {
	type Pair = ReturnType<typeof products>;
	for (const change of [
		({ t }: Pair) =>
			(t.strong_wind.uri = windUri.replace('run_date=2026-11-12', 'run_date=2026-11-13')),
		({ t }: Pair) => (t.storms[0].presence[1].members = 3),
		({ t }: Pair) => t.storms[0].presence.pop(),
		({ t }: Pair) => (t.storms[0].members[0].end_reason = 'end_of_fields'),
		({ t }: Pair) => (t.storms[0].members[0].track[0].mslp_min_hpa = 820),
		({ t }: Pair) => t.storms[0].members.pop(),
		({ t }: Pair) => (t.public_delivery_allowed = true),
		({ t }: Pair) => (t.storms[0].cone.available = true),
		({ t }: Pair) =>
			(t.storms[0].cone.reason = 'no_qualified_lead_with_quorum_and_centre_in_domain'),
		({ w }: Pair) => (w.snapshot_id = common.snapshot_id.slice(0, -1) + 'd'),
		({ w }: Pair) => (w.leads[0].members_above[100][4] = 1),
		({ w }: Pair) => (w.leads[0].members_available = 2),
		({ w }: Pair) => w.leads.pop(),
		({ w }: Pair) => w.leads[0].members_above[80].pop(),
		({ w }: Pair) => (w.leads[0].valid_time = '2026-11-12T12:00:00Z'),
		({ w }: Pair) => (w.domain = { ...w.domain, lat_min: 28 })
	]) {
		const pair = products([system()]);
		change(pair);
		pair.t.strong_wind.sha256 = sha(JSON.stringify(pair.w));
		await expect(readStorms(files(pair).cpu())).rejects.toThrow();
		await expect(readStorms(arc(pair).group())).rejects.toThrow();
	}
});
test('retire les deux couches dès le remplacement, sans rétablir une lecture antérieure', async () => {
	const d = files(products([system()]));
	let current: StormRun | undefined;
	const selection = stormSelection((run) => {
		current = run;
	});
	await selection.open(d.cpu());
	expect(frame(current, 72, 60).features.map((f) => f.geometry.type)).toContain('Polygon');
	expect(frame(current, 6, 60).features.map((f) => f.geometry.type)).toContain('Point');
	const stale = selection.open(d.gold());
	expect(frame(current, 72, 60).features).toEqual([]);
	await selection.open([]);
	await stale;
	expect(frame(current, 6, 60).features).toEqual([]);
	const late = selection.open(d.cpu());
	selection.clear();
	await late;
	expect(current).toBeUndefined();
});

function holdRead(file: File) {
	const read = file.arrayBuffer.bind(file);
	const started = Promise.withResolvers<void>();
	const resume = Promise.withResolvers<void>();
	vi.spyOn(file, 'arrayBuffer').mockImplementationOnce(async () => {
		started.resolve();
		await resume.promise;
		return read();
	});
	return { started: started.promise, resume: resume.resolve };
}

test.each(['cpu', 'gold', 'arc'] as const)(
	'masque les deux couches et permet de retirer pendant la lecture du reçu %s',
	async (kind) => {
		const pair = products([system()]);
		for (const threshold of [60, 80] as const) pair.w.leads[0].members_above[threshold][0] = 2;
		pair.t.strong_wind.sha256 = sha(JSON.stringify(pair.w));
		const group = kind === 'arc' ? arc(pair).group() : files(pair)[kind]();
		const gate = holdRead(group[2]);
		const show = vi.fn();
		const selection = stormSelection(show);
		await selection.open(files(pair).cpu());
		const visible = () =>
			frame(show.mock.lastCall?.[0], 6, 80).features.map((f) => f.geometry.type);
		expect(visible()).toEqual(expect.arrayContaining(['Polygon', 'LineString', 'Point']));
		const reading = selection.open(group);
		await gate.started;
		expect(show).toHaveBeenLastCalledWith(undefined, 'reading');
		expect(visible()).toEqual([]);
		selection.clear();
		expect(show).toHaveBeenLastCalledWith(undefined, 'idle');
		show.mockClear();
		gate.resume();
		await reading;
		expect(show).not.toHaveBeenCalled();
	}
);

test.each([true, false])(
	'ignore le reçu ARC tardif, y compris son erreur, si le nouveau choix est valide = %s',
	async (valid) => {
		const { group } = arc();
		const incoming = group(valid ? '{}' : undefined);
		const gate = holdRead(incoming[2]);
		const show = vi.fn();
		const selection = stormSelection(show);
		const first = selection.open(incoming);
		await gate.started;
		await selection.open(valid ? files().gold() : []);
		if (valid)
			expect(show).toHaveBeenLastCalledWith(expect.objectContaining({ storms: [] }), 'idle');
		else expect(show).toHaveBeenLastCalledWith(undefined, 'error');
		show.mockClear();
		gate.resume();
		await first;
		expect(show).not.toHaveBeenCalled();
	}
);

// Cas fictifs uniquement. Les centres et dispersions sont les sorties de
// scripts.wn2.calibration.member_summary (pyproj WGS84) pour les positions ci-dessous.
function coneCase() {
	const s = system();
	const flags = { '0.68': false, '0.9': true };
	const table = {
		schema: 'operational-cone-table/1',
		kind: 'extratropical',
		status: 'built_from_frozen_protocol_results',
		public_delivery_allowed: false,
		levels: [0.68, 0.9],
		member_seeds: common.member_seeds,
		step_hours: 6,
		maximum_lead_hours: 72,
		member_quorum: 2,
		scale_floor_km: 50,
		leads: [6, 18, 24].map((lead_hours) => ({
			lead_hours,
			factors: { '0.68': lead_hours === 18 ? 0 : 1, '0.9': 2 },
			under_covered: flags
		})),
		not_qualified_leads: [12, 30, 36, 42, 48, 54, 60, 66, 72].map((lead_hours) => ({
			lead_hours,
			reasons: ['availability_below_0.5']
		}))
	};
	const decision = {
		decided_by: 'Pam',
		decided_on: '2026-11-11',
		decision: 'Décision fictive réservée au test unitaire.',
		activated: true,
		table_sha256: sha(JSON.stringify(table))
	};
	const times = (i: number) =>
		new Date(Date.parse(init_time) + 21600000 * i).toISOString().replace('.000', '');
	for (const [i, m] of s.members.entries()) {
		const pos = { ...s.members[0].track[1], lat: i === 2 ? 49 : 48, lon: [-6, -2, -4][i] };
		m.track = [
			m.track[0],
			...Array.from({ length: i === 2 ? 1 : 3 }, (_, k) => ({
				...pos,
				lead_hours: 6 * (k + 1),
				valid_time: times(k + 1)
			}))
		];
	}
	s.presence = [3, 3, 2, 2].map((members, k) => ({ lead_hours: k * 6, members }));
	const cone = {
		available: true,
		table: {
			schema: table.schema,
			kind: table.kind,
			qualified: true,
			enabled_by: 'Pam, 2026-11-11',
			sha256: decision.table_sha256
		},
		entries: [
			{
				lead_hours: 6,
				valid_time: times(1),
				available_members: 3,
				centre: { lat: 48.34496309448152, lon: -4 },
				radius_km: { '0.68': 132.28773141001173, '0.90': 264.57546282002346 },
				under_covered: { '0.68': false, '0.90': true }
			},
			{
				lead_hours: 18,
				valid_time: times(3),
				available_members: 2,
				centre: { lat: 48.017360653706554, lon: -4 },
				radius_km: { '0.68': 0, '0.90': 298.4679304849258 },
				under_covered: { '0.68': false, '0.90': true }
			}
		]
	};
	Object.assign(s, { cone });
	const tableFile = () => new File([JSON.stringify(table)], 'extratropical-cones-v1.json');
	const group = (gold = false) => [
		...(gold ? files(products([s])).gold() : files(products([s])).cpu()),
		tableFile()
	];
	const review = () => vi.spyOn(cones, 'reviewedDecision').mockReturnValue(decision);
	return { s, cone, table, decision, group, review };
}

test('la recette refuse un cône auto-déclaré avec ou sans table tant que la décision manque', async () => {
	const c = coneCase();
	expect(cones.reviewedDecision()).toBeNull();
	await expect(readStorms(c.group())).rejects.toThrow();
	await expect(readStorms(c.group().slice(0, 3))).rejects.toThrow();
	c.review();
	vi.stubEnv('WAI_STORM_STAGING', 'true');
	await expect(readStorms(c.group())).rejects.toThrow();
});

test('la recette fictive CPU et Gold ne relie pas les trous et signale les niveaux sous-couverts', async () => {
	const c = coneCase();
	c.review();
	for (const group of [c.group(), c.group(true)]) {
		const result = await readStorms(group);
		const at = (hour: number) => frame(result, hour, 80).features.filter((f) => f.properties?.cone);
		const legend = (hour: number) =>
			render(StormConeLegend, { props: { cone: result.storms[0].cone, hour } }).body;
		expect(at(6).map((f) => f.properties?.cone)).toEqual(['0.90', '0.68', 'centre']);
		const ring = at(6)[1].geometry as GeoJSON.LineString;
		expect(ring.coordinates[0]).toEqual(ring.coordinates.at(-1));
		expect(ring.coordinates[0][1]).toBeCloseTo(49.534509343342286, 7);
		expect(ring.coordinates[(ring.coordinates.length - 1) / 4][0]).toBeCloseTo(
			-2.21570064431461,
			7
		);
		expect(at(12)).toEqual([]);
		expect(at(18).map((f) => f.properties?.cone)).toEqual(['0.90', 'centre']);
		expect(at(24)).toEqual([]);
		expect(legend(6)).toContain('2026-11-12 06:00 UTC');
		expect(legend(6)).toContain('48,345');
		expect(legend(6).match(/Sous-couverture/g)).toHaveLength(1);
		expect(legend(12)).toContain('Aucun cône');
		expect(legend(18)).toContain('0 km');
		expect(legend(18)).toContain('2 membres sur 3');
	}
});

test('décision, empreinte brute et paramètres du protocole restent indissociables', async () => {
	type Case = ReturnType<typeof coneCase>;
	for (const change of [
		(c: Case) => (c.decision.activated = false),
		(c: Case) => (c.decision.decided_by = 'Autre'),
		(c: Case) => (c.decision.decided_on = '2026-02-30'),
		(c: Case) => (c.decision.decision = ''),
		(c: Case) => (c.table.kind = 'tropical'),
		(c: Case) => (c.table.public_delivery_allowed = true),
		(c: Case) => c.table.leads.reverse(),
		(c: Case) => (c.table.leads[0].factors['0.9'] = -1),
		(c: Case) => (c.table.member_quorum = 1),
		(c: Case) => c.table.not_qualified_leads.pop(),
		(c: Case) => (c.table.not_qualified_leads[0].lead_hours = 6)
	]) {
		const c = coneCase();
		change(c);
		c.cone.table.sha256 = c.decision.table_sha256 = sha(JSON.stringify(c.table));
		c.review();
		await expect(readStorms(c.group())).rejects.toThrow();
	}
	const c = coneCase();
	c.review();
	const group = c.group();
	group[3] = new File([group[3], '\n'], group[3].name);
	await expect(readStorms(group)).rejects.toThrow();
});
test('refuse les trous comblés et tout écart entre les trajectoires, la table et les entrées', async () => {
	type Case = ReturnType<typeof coneCase>;
	for (const change of [
		(c: Case) => (c.cone.table.enabled_by = 'Pam, 2026-11-12'),
		(c: Case) => (c.cone.table.sha256 = sha('autre')),
		(c: Case) => (c.cone.table.kind = 'tropical'),
		(c: Case) => (c.cone.table.qualified = false),
		(c: Case) => c.cone.entries.pop(),
		(c: Case) => c.cone.entries.reverse(),
		(c: Case) =>
			c.cone.entries.splice(1, 0, {
				...c.cone.entries[1],
				lead_hours: 12,
				valid_time: '2026-11-12T12:00:00Z'
			}),
		(c: Case) => (c.cone.entries[1].available_members = 3),
		(c: Case) => (c.cone.entries[0].centre.lat += 0.001),
		(c: Case) => (c.cone.entries[0].valid_time = init_time),
		(c: Case) => (c.cone.entries[0].under_covered['0.90'] = false),
		(c: Case) => (c.cone.entries[0].radius_km['0.68'] += 0.001),
		(c: Case) => (c.cone.entries[0].radius_km['0.68'] = -1),
		(c: Case) => Object.assign(c.cone.entries[0], { category: 1 }),
		(c: Case) => (c.s.members[1].track[1].lon += 1)
	]) {
		const c = coneCase();
		change(c);
		c.review();
		await expect(readStorms(c.group())).rejects.toThrow();
	}
});
test('une table active distingue une absence de quorum ou un centre hors domaine du verrou', async () => {
	const c = coneCase();
	c.review();
	const s = system();
	s.cone.reason = 'no_qualified_lead_with_quorum_and_centre_in_domain';
	const load = () => readStorms([...files(products([s])).cpu(), c.group()[3]]);
	await expect(load()).rejects.toThrow();
	for (const [i, m] of s.members.slice(0, 2).entries())
		Object.assign(m.track[1], { lat: 72, lon: i === 0 ? -8 : 10 });
	await expect(load()).resolves.toBeTruthy();
	s.members[1].track.pop();
	s.presence[1].members = 1;
	await expect(load()).resolves.toBeTruthy();
	s.cone.reason = 'no_qualified_extratropical_table';
	await expect(load()).rejects.toThrow();
});

test.each([-12, 12])(
	'accepte le trou à 25° N et %i° calculé par Weather AI sans tracer de point',
	async (lon) => {
		const c = coneCase();
		c.review();
		// Pour les trois membres confondus, calibration.member_summary obtient 24.999999999999996°.
		for (const m of c.s.members) Object.assign(m.track[1], { lat: 25, lon });
		c.cone.entries.shift();
		const run = await readStorms(c.group());
		expect(frame(run, 6, 80).features.some((f) => f.properties?.cone)).toBe(false);
		expect(frame(run, 18, 80).features.some((f) => f.properties?.cone)).toBe(true);
		for (const m of c.s.members) m.track.length = 2;
		c.s.presence.length = 2;
		Object.assign(c.s, {
			cone: { available: false, reason: 'no_qualified_lead_with_quorum_and_centre_in_domain' }
		});
		await expect(readStorms(c.group(true))).resolves.toBeTruthy();
	}
);

test('aux quatre bornes, le centre fourni doit être dans le domaine et une entrée intérieure reste obligatoire', async () => {
	const c = coneCase();
	c.review();
	for (const [lat, lon, outsideLat, outsideLon] of [
		[25, 33, 24.999999999999996, 33],
		[72, 12, 72.00000000000001, 12],
		[63, -45, 63, -45.00000000000001],
		[63, 40, 63, 40.00000000000001]
	]) {
		for (const m of c.s.members.slice(0, 2)) Object.assign(m.track[3], { lat, lon });
		Object.assign(c.cone.entries[1], {
			centre: { lat, lon },
			radius_km: { '0.68': 0, '0.90': 100 }
		});
		const run = await readStorms(c.group());
		expect(cones.coneAt(run.storms[0].cone, 18)?.centre).toEqual({ lat, lon });
		c.cone.entries[1].centre = { lat: outsideLat, lon: outsideLon };
		await expect(readStorms(c.group())).rejects.toThrow();
		const entry = c.cone.entries.pop()!;
		for (const m of c.s.members.slice(0, 2))
			Object.assign(m.track[3], {
				lat: lat + (lat === 25 ? 1 : -1) * 1e-12,
				lon: lon + (lon === -45 ? 1 : -1) * 1e-12
			});
		await expect(readStorms(c.group())).rejects.toThrow();
		c.cone.entries.push(entry);
	}
});

test('un reçu de rejeu doit citer la même table et une empreinte de rapport d’origine', async () => {
	const c = coneCase();
	c.review();
	const d = files(products([c.s]));
	const replay = { table_sha256: c.decision.table_sha256, report_sha256: sha('rapport fictif') };
	Object.assign(d.report, { cone_replay: replay });
	const open = () => readStorms([...d.cpu(), c.group()[3]]);
	await expect(open()).resolves.toBeTruthy();
	replay.table_sha256 = sha('autre table');
	await expect(open()).rejects.toThrow();
	replay.table_sha256 = c.decision.table_sha256;
	replay.report_sha256 = '';
	await expect(open()).rejects.toThrow();
});

test('à deux rayons nuls le centre reste visible sans ligne fictive', async () => {
	const c = coneCase();
	c.table.leads[1].factors['0.9'] = 0;
	c.cone.entries[1].radius_km['0.90'] = 0;
	c.cone.table.sha256 = c.decision.table_sha256 = sha(JSON.stringify(c.table));
	c.review();
	const run = await readStorms(c.group());
	const features = frame(run, 18, 80).features.filter((f) => f.properties?.cone);
	expect(features).toHaveLength(1);
	expect(features[0].geometry).toEqual({ type: 'Point', coordinates: [-4, 48.017360653706554] });
	c.cone.entries[1].radius_km['0.90'] = Number.MIN_VALUE;
	await expect(readStorms(c.group())).rejects.toThrow();
});
