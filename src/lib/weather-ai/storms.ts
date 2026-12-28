// Lecture privée des sorties de private_cycle et private_gold. Aucune requête au portail.
import {
	type StormCone,
	type VerifiedTable,
	checkCone,
	reviewedDecision,
	verifiedTable
} from './storm-cones';
import { phases, stormFeatures } from './storm-render';
import { syntheticProducts } from './storm-staging';

export const mention =
	'Produit expérimental. La vigilance météorologique de Météo-France est la seule référence officielle.';
export { palette, phases, scale, stormLabel } from './storm-render';

type Point = {
	lat: number;
	lon: number;
	lead_hours: number;
	valid_time: string;
	mslp_min_hpa: number;
	max_wind10_kmh: number | null;
	deepening_24h_hpa: number | null;
	structure_label: keyof typeof phases | null;
};
type Identity = {
	storm_id: string;
	official_name: { name: string; named_by: string; reference: string } | null;
	public_term: string;
};
type Storm = Identity & {
	cone: StormCone;
	presence: { lead_hours: number; members: number }[];
	members: { member: number; seed: number; end_reason: string; track: Point[] }[];
};
type Lead = {
	lead_hours: number;
	valid_time: string;
	members_available: number;
	members_above: Record<number, number[]>;
};
export type StormRun = { storms: Storm[]; leads: Lead[]; init: string; withTable: boolean };
// Le rattachement et le vocabulaire proviennent de Weather AI, jamais des fichiers sélectionnés.
function checkIdentities(storms: Storm[], version: string, init: string) {
	const annual = storms.some((s) => /^ecmwf-tf:[0-9]{4}:[0-9]{2}[A-Z]$/.test(s.storm_id));
	check(version === (annual ? 'storm-tracks-product/1.2.0' : 'storm-tracks-product/1.1.0'));
	const table: Record<string, Identity> = JSON.parse(import.meta.env.WAI_STORM_IDENTITIES ?? '{}');
	check(table);
	for (const { storm_id: id, official_name: name, public_term } of storms) {
		// ADR 0005, point 4. Même après un trou, la clé interne date du premier cycle.
		const binding = Object.entries(table).find(([, r]) => r.storm_id === id);
		const origin = binding?.[0] ?? id;
		check(typeof origin === 'string');
		const match = /^wai-etc:(\d{4})(\d\d)(\d\d)(00|06|12|18):[1-4]$/.exec(origin);
		check(match);
		const [, year, month, day, hour] = match;
		const first = year + '-' + month + '-' + day + 'T' + hour + ':00:00Z';
		check(
			Number(year) >= 1940 &&
				first <= init &&
				new Date(first).toISOString() === first.replace('Z', '.000Z')
		);
		const row = binding?.[1];
		if (!row) {
			check(!Object.hasOwn(table, id) && name === null && public_term === 'dépression');
			continue;
		}
		check(
			name &&
				row.official_name &&
				Object.keys(name).length === 3 &&
				name.name === row.official_name.name &&
				name.named_by === row.official_name.named_by &&
				name.reference === row.official_name.reference &&
				public_term === row.public_term
		);
	}
}
function check(ok: unknown): asserts ok {
	if (!ok) throw new Error('Produits incompatibles ou incomplets');
}
function bounded(x: number, min: number, max: number) {
	return Number.isFinite(x) && x >= min && x <= max;
}
async function sha256(bytes: ArrayBuffer) {
	const digest = await crypto.subtle.digest('SHA-256', bytes);
	return Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('');
}

function decode(bytes: ArrayBuffer) {
	return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
}

function required(files: readonly File[], name: string, max: number) {
	const file = files.find((f) => f.name === name);
	check(file && file.size > 0 && file.size <= max);
	return file;
}

export function coneDecision() {
	return import.meta.env.DEV && !import.meta.env.WAI_STORM_STAGING ? reviewedDecision() : null;
}

export function localDepositName() {
	if (
		import.meta.env.DEV &&
		!import.meta.env.WAI_STORM_STAGING &&
		['http:', 'https:'].includes(globalThis.location?.protocol) &&
		['localhost', '127.0.0.1', '[::1]'].includes(globalThis.location?.hostname)
	)
		return 'storm-gold-check.json';
}

// Les URI Gold sont des identifiants à comparer. Elles ne sont jamais ouvertes.
export async function readStorms(files: readonly File[]): Promise<StormRun> {
	const decision = coneDecision();
	let table: VerifiedTable | undefined;
	if (files.length === 4) {
		check(decision);
		const bytes = await required(files, 'extratropical-cones-v1.json', 4 * 1024 ** 2).arrayBuffer();
		const hash = await sha256(bytes);
		check(hash === decision.table_sha256);
		table = verifiedTable(decode(bytes), hash, decision);
	} else check(files.length === 3);
	const gold = files.some((f) => f.name === 'part-0.json');
	const tracks = required(files, 'storms.json', 500000);
	const wind = required(files, gold ? 'part-0.json' : 'wind.json', 1000000);
	const [trackBytes, windBytes] = await Promise.all([tracks.arrayBuffer(), wind.arrayBuffer()]);
	const t = decode(trackBytes),
		w = decode(windBytes);
	const [tracksHash, windHash] = await Promise.all([sha256(trackBytes), sha256(windBytes)]);
	if (import.meta.env.WAI_STORM_STAGING) check(syntheticProducts(tracksHash, windHash));
	const day = t.init_time.slice(0, 10);
	const prefix = 's3://wai-gold/products/run_date=' + day + '/run_id=' + t.run_id;
	const windUri = prefix + '/product_id=europe-strong-wind-members/part-0.json';
	check(
		t.strong_wind.available === true &&
			t.strong_wind.sha256 === windHash &&
			t.strong_wind.uri === windUri
	);
	check(t.product_id === 'europe-storm-tracks' && t.system_family === 'midlatitude_storm');
	check(
		w.schema_version === 'storm-strong-wind-product/1.0.0' &&
			w.product_id === 'europe-strong-wind-members' &&
			w.variable === '10m_wind_speed' &&
			JSON.stringify(w.thresholds_kmh) === '[60,80,100]'
	);
	check(
		t.strong_wind.schema_version === w.schema_version && t.strong_wind.product_id === w.product_id
	);
	check(
		/^wn2-input-set-sha256-[a-f0-9]{64}$/.test(t.snapshot_id) &&
			/^\d{4}-\d\d-\d\dT(00|06|12|18):00:00Z$/.test(t.init_time)
	);
	check(
		t.run_id ===
			'wn2-oper-' +
				t.init_time.replace(/[-:]/g, '') +
				'-' +
				t.snapshot_id.slice('wn2-input-set-sha256-'.length).slice(0, 12)
	);
	for (const doc of [t, w]) {
		check(
			doc.run_id === t.run_id && doc.init_time === t.init_time && doc.snapshot_id === t.snapshot_id
		);
		check(
			doc.public_delivery_allowed === false &&
				doc.alert_authority === false &&
				doc.experimental === true &&
				doc.mention === mention &&
				doc.domain.lat_min === 25 &&
				doc.domain.lat_max === 72 &&
				doc.domain.lon_min === -45 &&
				doc.domain.lon_max === 40 &&
				doc.official_reference.label === 'Vigilance météorologique de Météo-France' &&
				doc.official_reference.url === 'https://vigilance.meteofrance.fr/'
		);
		check(
			doc.member_count === 3 &&
				JSON.stringify(doc.member_seeds) === '[20260822,20260823,20260824]' &&
				doc.step_hours === 6 &&
				doc.maximum_lead_hours === 72
		);
	}
	const g = w.grid;
	check(
		g.nlat === 48 &&
			g.nlon === 86 &&
			g.lat_first === 25 &&
			g.lon_first === -45 &&
			g.lat_last === 72 &&
			g.lon_last === 40 &&
			g.order === 'lat_major_ascending' &&
			g.resolution_deg === 1
	);
	const valid = (hour: number) =>
		new Date(Date.parse(t.init_time) + 3600000 * hour).toISOString().replace('.000', '');
	check(valid(0) === t.init_time);
	const leads: Lead[] = w.leads;
	check(Array.isArray(leads) && leads.length === 12);
	for (const [i, l] of leads.entries()) {
		check(
			l.members_available === 3 &&
				l.lead_hours === (i + 1) * 6 &&
				l.valid_time === valid(l.lead_hours)
		);
		const [a, b, c] = [60, 80, 100].map((s) => l.members_above[s]);
		for (const grid of [a, b, c])
			check(
				Array.isArray(grid) &&
					grid.length === 4128 &&
					grid.every((x) => Number.isInteger(x) && x >= 0 && x <= 3)
			);
		check(a.every((x, j) => x >= b[j] && b[j] >= c[j]));
	}
	const storms: Storm[] = t.storms;
	check(
		Array.isArray(storms) &&
			storms.length <= 4 &&
			storms.every((s, i) => i === 0 || s.storm_id > storms[i - 1].storm_id)
	);
	checkIdentities(storms, t.schema_version, t.init_time);
	for (const storm of storms) {
		check(Object.keys(storm).length === 6);
		check(Array.isArray(storm.members) && storm.members.length === 3);
		for (const [i, m] of storm.members.entries()) {
			check(
				Object.keys(m).length === 4 &&
					m.member === i &&
					m.seed === 20260822 + i &&
					Array.isArray(m.track) &&
					m.track.length > 0 &&
					(m.track.length === 13
						? m.end_reason === 'end_of_fields'
						: m.track.length < 13 && ['lost', 'filled', 'left_domain'].includes(m.end_reason))
			);
			for (const [k, p] of m.track.entries()) {
				check(
					Object.keys(p).length === 8 &&
						p.lead_hours === k * 6 &&
						p.valid_time === valid(k * 6) &&
						bounded(p.lat, 25, 72) &&
						bounded(p.lon, -45, 40)
				);
				check(
					bounded(p.mslp_min_hpa, 850, 1090) &&
						(p.structure_label === null ||
							(k > 0 &&
								typeof p.structure_label === 'string' &&
								Object.hasOwn(phases, p.structure_label)))
				);
				check(
					k === 0
						? p.max_wind10_kmh === null
						: p.max_wind10_kmh !== null && bounded(p.max_wind10_kmh, 0, 500)
				);
				check(
					k < 4
						? p.deepening_24h_hpa === null
						: Number.isFinite(p.deepening_24h_hpa) &&
								Math.abs(
									m.track[k - 4].mslp_min_hpa - p.mslp_min_hpa - Number(p.deepening_24h_hpa)
								) < 0.011
				);
			}
		}
		check(
			Array.isArray(storm.presence) &&
				storm.presence.length === Math.max(...storm.members.map((m) => m.track.length))
		);
		for (const [i, p] of storm.presence.entries()) {
			check(
				Object.keys(p).length === 2 &&
					p.lead_hours === 6 * i &&
					p.members === storm.members.filter((m) => m.track.length > i).length
			);
		}
		checkCone(storm.cone, storm.members, table);
	}
	const name = import.meta.env.DEV && localDepositName();
	if (name && files.some((f) => f.name === name)) {
		check(gold && files.length === 3);
		const proof = required(files, name, 32 << 10);
		checkDeposit(await proof.arrayBuffer(), t.init_time, storms.length, tracksHash, windHash);
	} else {
		const proof = required(files, gold ? t.run_id + '.private.json' : 'report.json', 500000);
		checkReceipt(await proof.arrayBuffer(), gold, t, {
			prefix,
			windUri,
			tracksHash,
			windHash,
			tableHash: table?.ref.sha256
		});
	}
	return { storms, leads, init: t.init_time, withTable: !!table };
}

function digest(value: unknown) {
	return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
}

// gold_job._deposit ne livre ni les sept sources ni les versionId. Seuls les deux
// produits sélectionnés peuvent être rapprochés des empreintes de ce reçu de confiance.
function checkDeposit(
	proof: ArrayBuffer,
	cycle: string,
	systems: number,
	tracks: string,
	wind: string
) {
	const text = new TextDecoder('utf-8', { fatal: true }).decode(proof);
	const r = JSON.parse(text);
	const expected = {
		schema: 'private-storm-deposit/1',
		status: 'verified',
		public_delivery_allowed: false,
		cycle,
		systems,
		members: 3,
		object_count: 7,
		wind_leads: 12,
		tracks_sha256: tracks,
		wind_sha256: wind
	};
	const numbers = [
		'source_run_id',
		'source_run_attempt',
		'rehearsal_run_id',
		'rehearsal_run_attempt',
		'bytes_verified'
	];
	const commits = ['source_commit', 'rehearsal_commit'];
	const hashes = [
		'source_sha256',
		'rehearsal_sha256',
		'tracks_version_sha256',
		'wind_version_sha256'
	];
	check(
		Object.keys(r).length ===
			Object.keys(expected).length + numbers.length + commits.length + hashes.length &&
			Object.entries(expected).every(([key, value]) => r[key] === value) &&
			numbers.every((key) => Number.isSafeInteger(r[key]) && r[key] > 0) &&
			r.source_run_id !== r.rehearsal_run_id &&
			// versioned_read._plan borne input.nc et trois paires prévision/métadonnées.
			bounded(r.bytes_verified, 7, (128 + 3 * (512 + 4)) * 1024 ** 2) &&
			commits.every((key) => typeof r[key] === 'string' && /^[a-f0-9]{40}$/.test(r[key])) &&
			hashes.every((key) => digest(r[key])) &&
			// Objet plat, valeurs sans blancs. Refuser les clés répétées et les entiers arrondis par JSON.parse.
			JSON.stringify(r) === text.replace(/\s/g, '')
	);
}
function validPublication(value: unknown, init: string) {
	return (
		typeof value === 'string' &&
		/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/i.test(value) &&
		Date.parse(value) >= Date.parse(init) &&
		new Date(value).toISOString().slice(0, 19) === value.slice(0, 19).toUpperCase()
	);
}

// Les deux producteurs privés livrent des preuves différentes pour un même couple de produits.
function checkReceipt(
	proof: ArrayBuffer,
	gold: boolean,
	t: {
		run_id: string;
		snapshot_id: string;
		init_time: string;
		product_id: string;
		member_seeds: number[];
		storms: Storm[];
	},
	expected: {
		prefix: string;
		windUri: string;
		tracksHash: string;
		windHash: string;
		tableHash?: string;
	}
) {
	const { prefix, windUri, tracksHash, windHash } = expected;
	const { storms } = t;
	const day = t.init_time.slice(0, 10);
	const report = decode(proof);
	if (Object.hasOwn(report, 'cone_replay')) {
		const replay = report.cone_replay;
		check(
			!gold &&
				expected.tableHash &&
				replay.table_sha256 === expected.tableHash &&
				digest(replay.report_sha256) &&
				Object.keys(replay).length === 2
		);
	}
	const src = report.sources;
	check(
		report.public_delivery_allowed === false &&
			src.run_id === t.run_id &&
			src.snapshot_id === t.snapshot_id &&
			src.init_time_utc === t.init_time &&
			digest(src['input.nc'])
	);
	check(Array.isArray(src.members) && src.members.length === 3);
	for (const [i, m] of src.members.entries()) {
		check(m.run_id === t.run_id + (i ? '-m' + i : '') && m.seed === t.member_seeds[i]);
	}
	for (const key of ['raw_forecast.npz', 'run.json']) {
		const hashes = new Set<string>();
		for (const member of src.members) {
			check(digest(member[key]));
			hashes.add(member[key]);
		}
		check(hashes.size === 3);
	}
	if (gold) {
		const c = report.catalog_preview;
		check(
			report.mention === mention && report.wind.uri === windUri && report.wind.sha256 === windHash
		);
		check(
			c.schema_version === '1.0.0' &&
				c.experimental === true &&
				c.run_id === t.run_id &&
				c.catalog_id === 'storms-catalog-' + t.run_id &&
				c.catalog_uri === prefix + '/storms-catalog.json' &&
				c.run_date === day &&
				validPublication(c.published_at, t.init_time) &&
				Array.isArray(c.products) &&
				c.products.length === 1
		);
		const [entry] = c.products;
		check(
			entry.experimental === true &&
				entry.run_id === t.run_id &&
				entry.snapshot_id === t.snapshot_id &&
				entry.product_id === t.product_id &&
				entry.valid_time === t.init_time &&
				entry.sha256 === tracksHash &&
				entry.uri === prefix + '/product_id=europe-storm-tracks/storms.json' &&
				entry.lineage_uri ===
					's3://wai-bronze/run-manifests/run_date=' + day + '/' + t.run_id + '.json' &&
				typeof entry.license_notice === 'string' &&
				entry.license_notice.trim() &&
				typeof entry.attribution === 'string' &&
				entry.attribution.trim()
		);
	} else {
		check(
			report.run_id === t.run_id &&
				report.snapshot_id === t.snapshot_id &&
				report.init_time === t.init_time &&
				report.sha256['storms.json'] === tracksHash &&
				report.sha256['wind.json'] === windHash &&
				report.systems === storms.length &&
				Object.keys(report.members_at_72h).length === storms.length
		);
		for (const storm of storms) {
			check(
				report.members_at_72h[storm.storm_id] ===
					storm.members.filter((m) => m.track.length === 13).length
			);
		}
	}
}

// Un remplacement invalide immédiatement la lecture en cours et les deux couches.
export function stormSelection(
	show: (run: StormRun | undefined, state: 'idle' | 'reading' | 'error') => void
) {
	let pending = 0;
	function clear() {
		pending++;
		show(undefined, 'idle');
	}
	return {
		clear,
		async open(files: readonly File[]) {
			const id = ++pending;
			show(undefined, 'reading');
			try {
				const run = await readStorms(files);
				if (id === pending) show(run, 'idle');
			} catch {
				if (id === pending) show(undefined, 'error');
			}
		}
	};
}

export function frame(
	run: StormRun | undefined,
	hour: number,
	threshold: number
): GeoJSON.FeatureCollection {
	return stormFeatures(run, hour, threshold, true, true, !!run?.withTable && !!coneDecision());
}
