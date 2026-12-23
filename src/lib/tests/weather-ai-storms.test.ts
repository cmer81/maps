import { createHash } from 'node:crypto';
import { afterEach, expect, test, vi } from 'vitest';

import { stormIdentities } from '../../../vite.config';
import {
	type StormRun,
	frame,
	mention,
	readStorms,
	stormLabel,
	stormSelection
} from '../weather-ai/storms';

afterEach(() => vi.unstubAllEnvs());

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
