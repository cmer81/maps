// Contrat Weather AI europe-storms-public-product/1.0.0. Un seul objet vérifié,
// indépendant des trajectoires tropicales et des fichiers de recette privée.
import { type StormCone, type VerifiedTable, checkCone } from './storm-cones';

import type { StormsCatalogEntry } from './api';
import type { StormRun } from './storms';

export const PUBLIC_STORM_ID = 'europe-storms-public';
const mention =
	'Produit expérimental. La vigilance météorologique de Météo-France est la seule référence officielle.';
const officialReference = {
	label: 'Vigilance météorologique de Météo-France',
	url: 'https://vigilance.meteofrance.fr/'
};
export const PUBLIC_STORM_LICENSE =
	'Poids WeatherNext Cyclones Mini (wnc-mini-2023) sous licence CC BY 4.0. Code WeatherNext sous licence Apache-2.0.';
export const PUBLIC_STORM_ATTRIBUTION =
	'Calcul de l’association Infoclimat. Produit non officiellement soutenu par Google. ' +
	'Vent du modèle à 10 m en membres sur trois, sans prévision de rafales. ' +
	'ECMWF does not accept any liability whatsoever for any error or omission in ' +
	'the data, their availability, or for any loss or damage arising from their use. ' +
	'WeatherNext Cyclones Mini (2023), Google DeepMind; ECMWF open data (CC BY 4.0), modified; ' +
	'OSTIA SST, Met Office; Generated using E.U. Copernicus Marine Service Information; https://doi.org/10.48670/moi-00165';

export type PublicStormCone =
	| { available: false; reason: 'no_qualified_lead_with_quorum_and_centre_in_domain' }
	| Omit<Extract<StormCone, { available: true }>, 'table'>;
export type PublicStorm = {
	storm_id: string;
	official_name: { name: string; named_by: string } | null;
	public_term: 'tempête' | 'dépression';
	members: {
		member: number;
		end_reason: 'filled' | 'left_domain' | 'lost' | 'end_of_fields';
		track: StormRun['storms'][number]['members'][number]['track'];
	}[];
	presence: { lead_hours: number; members: number }[];
	cone: PublicStormCone;
};
export type PublicStormRun = {
	runId: string;
	snapshotId: string;
	init: string;
	sha256: string;
	tableSha256: string;
	qualifiedLeadHours: number[];
	storms: PublicStorm[];
	leads: StormRun['leads'];
	mention: string;
	officialReference: typeof officialReference;
	attribution: string;
	licenseNotice: string;
};

// Retourner ici uniquement la table contrôlée en revue via verifiedTable après
// activation scientifique et décision de diffusion. Aucun choix depuis le réseau.
export function reviewedPublicTable(): VerifiedTable | null {
	return null;
}

function check(ok: unknown): asserts ok {
	if (!ok) throw new Error('Produit public de tempêtes européennes incompatible');
}

function shape<K extends string>(x: unknown, ...keys: K[]): asserts x is Record<K, unknown> {
	check(
		x &&
			typeof x === 'object' &&
			!Array.isArray(x) &&
			Object.keys(x).length === keys.length &&
			keys.every((k) => Object.hasOwn(x, k))
	);
}

function fixed(x: unknown, expected: Record<string, string | number | string[] | number[]>) {
	shape(x, ...Object.keys(expected));
	for (const [k, v] of Object.entries(expected)) check(JSON.stringify(x[k]) === JSON.stringify(v));
}
function valid(init: string, hours: number) {
	return new Date(Date.parse(init) + hours * 3600000).toISOString().replace('.000Z', 'Z');
}
function cycle(init: string) {
	return (
		typeof init === 'string' &&
		/^\d{4}-\d\d-\d\dT(00|06|12|18):00:00Z$/.test(init) &&
		valid(init, 0) === init
	);
}

export function checkStormEntry(entry: StormsCatalogEntry, table: VerifiedTable) {
	shape(
		entry,
		'product_id',
		'run_id',
		'valid_time',
		'snapshot_id',
		'sha256',
		'table_sha256',
		'experimental',
		'license_notice',
		'attribution',
		'mention'
	);
	const { valid_time: init, snapshot_id: snapshot } = entry;
	check(
		entry.product_id === PUBLIC_STORM_ID &&
			entry.experimental === true &&
			entry.mention === mention &&
			entry.attribution === PUBLIC_STORM_ATTRIBUTION &&
			entry.license_notice === PUBLIC_STORM_LICENSE
	);
	check(
		cycle(init) &&
			typeof snapshot === 'string' &&
			/^wn2-input-set-sha256-[a-f0-9]{64}$/.test(snapshot) &&
			entry.run_id ===
				'wn2-oper-' +
					init.replace(/[-:]/g, '') +
					'-' +
					snapshot.slice('wn2-input-set-sha256-'.length).slice(0, 12)
	);
	for (const hash of [entry.sha256, entry.table_sha256])
		check(typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash));
	check(entry.table_sha256 === table.ref.sha256);
}

// ADR 0005, storm_product.EUROPEAN_NAMING_SERVICES. Le bulletin et le
// rattachement à l'identifiant restent vérifiés par le producteur.
const europeanServices = new Set([
	'Météo-France',
	'AEMET',
	'IPMA',
	'Météo Luxembourg',
	'Met Office',
	'Met Éireann',
	'KNMI',
	'DMI',
	'MET Norway',
	'SMHI',
	'DWD',
	'MeteoSwiss',
	'GeoSphere Austria',
	'IRM',
	'CHMI',
	'IMGW',
	'SHMU',
	'HungaroMet',
	'ARSO',
	'Aeronautica Militare',
	'DHMZ',
	'IHMS Montenegro',
	'Malta Meteorological Office',
	'HNMS',
	'Cyprus Department of Meteorology',
	'IMS'
]);
function vocabulary(text: string) {
	check(typeof text === 'string' && text.trim() === text && !/[\p{C}%]|s3:\/\//iu.test(text));
	const folded = text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
	check(!/cyclone|ouragan|typhon|categorie|category|hurricane|typhoon|saffir/.test(folded));
}
function identity(
	{ storm_id: id, official_name: name, public_term: term }: PublicStorm,
	init: string
) {
	vocabulary(id);
	const internal = /^wai-etc:(\d{4})(\d\d)(\d\d)(\d\d):[1-9]\d*$/.exec(id);
	if (internal) {
		const [, year, month, day, hour] = internal;
		const origin = year + '-' + month + '-' + day + 'T' + hour + ':00:00Z';
		check(Number(year) >= 1940 && cycle(origin) && origin <= init);
	} else {
		check(
			/^(?:(?:atcf|ecmwf-tf):[A-Za-z0-9_.-]+|ecmwf-tf:\d{4}:\d{2}[A-Z])$/.test(id) && name !== null
		);
	}
	if (name === null) {
		check(term === 'dépression');
		return;
	}
	shape(name, 'name', 'named_by');
	for (const text of [name.name, name.named_by]) {
		vocabulary(text);
		check(text.length > 0 && [...text].length <= 100);
	}
	const european = europeanServices.has(name.named_by);
	check((!internal || european) && term === (european ? 'tempête' : 'dépression'));
}

function bounded(x: number, min: number, max: number) {
	return Number.isFinite(x) && x >= min && x <= max;
}
function system(s: PublicStorm, init: string, table: VerifiedTable) {
	shape(s, 'storm_id', 'public_term', 'official_name', 'members', 'presence', 'cone');
	identity(s, init);
	check(Array.isArray(s.members) && s.members.length === 3);
	for (const [member, m] of s.members.entries()) {
		shape(m, 'member', 'track', 'end_reason');
		const t = m.track;
		check(m.member === member && Array.isArray(t) && t.length >= 1 && t.length <= 13);
		check(
			t.length === 13
				? m.end_reason === 'end_of_fields'
				: ['filled', 'lost', 'left_domain'].includes(m.end_reason)
		);
		for (const [k, p] of t.entries()) {
			shape(
				p,
				'lead_hours',
				'valid_time',
				'lat',
				'lon',
				'mslp_min_hpa',
				'max_wind10_kmh',
				'deepening_24h_hpa',
				'structure_label'
			);
			check(
				p.lead_hours === k * 6 &&
					p.valid_time === valid(init, k * 6) &&
					bounded(p.lat, 25, 72) &&
					bounded(p.lon, -45, 40) &&
					bounded(p.mslp_min_hpa, 850, 1090)
			);
			check(
				p.structure_label === null ||
					(k > 0 && ['hybrid', 'extratropical', 'tropical'].includes(p.structure_label))
			);
			check(
				k === 0
					? p.max_wind10_kmh === null
					: p.max_wind10_kmh !== null && Number.isFinite(p.max_wind10_kmh) && p.max_wind10_kmh >= 0
			);
			check(
				k < 4
					? p.deepening_24h_hpa === null
					: p.deepening_24h_hpa !== null &&
							Number.isFinite(p.deepening_24h_hpa) &&
							Math.abs(t[k - 4].mslp_min_hpa - p.mslp_min_hpa - p.deepening_24h_hpa) <= 0.011
			);
		}
	}
	check(
		Array.isArray(s.presence) &&
			s.presence.length === Math.max(...s.members.map((m) => m.track.length))
	);
	for (const [i, p] of s.presence.entries()) {
		shape(p, 'lead_hours', 'members');
		check(
			p.lead_hours === i * 6 && p.members === s.members.filter((m) => m.track.length > i).length
		);
	}
	// La projection publique ne transporte aucune table. Réutiliser la vérification
	// géodésique et celle des trous avec la seule décision locale.
	const cone = s.cone;
	if (cone.available === true) {
		shape(cone, 'available', 'entries');
		checkCone({ ...cone, table: table.ref }, s.members, table);
	} else checkCone(cone, s.members, table);
}

function windLeads(wind: unknown, init: string) {
	shape(wind, 'variable', 'thresholds_kmh', 'grid', 'leads');
	check(
		wind.variable === '10m_wind_speed' && JSON.stringify(wind.thresholds_kmh) === '[60,80,100]'
	);
	fixed(wind.grid, {
		resolution_deg: 1,
		lat_first: 25,
		lat_last: 72,
		nlat: 48,
		lon_first: -45,
		lon_last: 40,
		nlon: 86,
		order: 'lat_major_ascending'
	});
	const leads = wind.leads as StormRun['leads'];
	check(Array.isArray(leads) && leads.length === 12);
	for (const [i, l] of leads.entries()) {
		shape(l, 'lead_hours', 'valid_time', 'members_available', 'members_above');
		check(
			l.lead_hours === (i + 1) * 6 &&
				l.valid_time === valid(init, l.lead_hours) &&
				l.members_available === 3
		);
		shape(l.members_above, '60', '80', '100');
		const [a, b, c] = [60, 80, 100].map((k) => l.members_above[k]);
		for (const grid of [a, b, c])
			check(
				Array.isArray(grid) &&
					grid.length === 48 * 86 &&
					grid.every((x) => Number.isInteger(x) && x >= 0 && x <= 3)
			);
		check(a.every((x, j) => x >= b[j] && b[j] >= c[j]));
	}
	return leads;
}

export function validatePublicStorms(
	doc: unknown,
	entry: StormsCatalogEntry,
	table: VerifiedTable
): PublicStormRun {
	checkStormEntry(entry, table);
	shape(
		doc,
		'schema_version',
		'product_id',
		'run_id',
		'init_time',
		'snapshot_id',
		'experimental',
		'alert_authority',
		'public_delivery_allowed',
		'system_family',
		'mention',
		'official_reference',
		'domain',
		'member_count',
		'step_hours',
		'maximum_lead_hours',
		'calibration',
		'storms',
		'wind'
	);
	const {
		valid_time: init,
		run_id: runId,
		snapshot_id: snapshotId,
		sha256,
		table_sha256: tableSha256
	} = entry;
	check(
		doc.schema_version === 'europe-storms-public-product/1.0.0' &&
			doc.product_id === PUBLIC_STORM_ID &&
			doc.run_id === runId &&
			doc.init_time === init &&
			doc.snapshot_id === snapshotId &&
			doc.experimental === true &&
			doc.alert_authority === false &&
			doc.public_delivery_allowed === true &&
			doc.system_family === 'midlatitude_storm' &&
			doc.mention === mention &&
			doc.member_count === 3 &&
			doc.step_hours === 6 &&
			doc.maximum_lead_hours === 72
	);
	fixed(doc.official_reference, officialReference);
	fixed(doc.domain, { lat_min: 25, lat_max: 72, lon_min: -45, lon_max: 40 });
	const qualifiedLeadHours = table.leads.map((row) => row.lead_hours);
	fixed(doc.calibration, {
		kind: 'extratropical',
		status: 'qualified_leads_only',
		table_sha256: table.ref.sha256,
		member_quorum: 2,
		levels: ['0.68', '0.90'],
		qualified_lead_hours: qualifiedLeadHours
	});
	const storms = doc.storms as PublicStorm[];
	check(Array.isArray(storms) && storms.length <= 4);
	for (const [i, s] of storms.entries()) {
		system(s, init, table);
		check(i === 0 || s.storm_id > storms[i - 1].storm_id);
	}
	return {
		runId,
		snapshotId,
		init,
		sha256,
		tableSha256,
		qualifiedLeadHours,
		storms,
		leads: windLeads(doc.wind, init),
		mention,
		officialReference: { ...officialReference },
		attribution: entry.attribution,
		licenseNotice: entry.license_notice
	};
}
