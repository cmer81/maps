// ADR 0005, produit privé europe-storm-tracks. Aucune table ni décision dans les produits lus.
import { type Position, contour, memberCentre } from './storm-geodesy';

export const lockedReason = 'no_qualified_extratropical_table';
const noEntry = 'no_qualified_lead_with_quorum_and_centre_in_domain';
export const levels = ['0.90', '0.68'] as const;
export const strokes = { '0.68': '#9e2448', '0.90': '#352376' };
type Level = (typeof levels)[number];
type Row = {
	lead_hours: number;
	factors: Record<'0.68' | '0.9', number>;
	under_covered: Record<'0.68' | '0.9', boolean>;
};
type Ref = { schema: string; kind: string; qualified: boolean; enabled_by: string; sha256: string };
type Entry = {
	lead_hours: number;
	valid_time: string;
	available_members: number;
	centre: Position;
	radius_km: Record<Level, number>;
	under_covered: Record<Level, boolean>;
};
export type StormCone =
	| { available: false; reason: typeof lockedReason | typeof noEntry }
	| { available: true; table: Ref; entries: Entry[] };
type Decision = {
	activated: boolean;
	table_sha256: string;
	decided_by: string;
	decided_on: string;
	decision: string;
};

// À remplacer en revue seulement par la dernière décision, après cone_table.active()
// dans Weather AI. Aucun drapeau, fichier sélectionné ou reçu ne peut lever le verrou.
export function reviewedDecision(): Decision | null {
	return null;
}

function check(ok: unknown): asserts ok {
	if (!ok) throw new Error('Cône de position incompatible');
}
function shape(value: object, ...keys: string[]) {
	check(
		value && Object.keys(value).length === keys.length && keys.every((k) => Object.hasOwn(value, k))
	);
}
function radius(x: number) {
	return Number.isFinite(x) && x >= 0;
}

type SourceTable = {
	schema: string;
	kind: string;
	status: string;
	public_delivery_allowed: boolean;
	member_seeds: number[];
	member_quorum: number;
	scale_floor_km: number;
	levels: number[];
	step_hours: number;
	maximum_lead_hours: number;
	leads: Row[];
	not_qualified_leads: { lead_hours: number; reasons: string[] }[];
};
export function verifiedTable(source: SourceTable, sha256: string, decision: Decision) {
	const { decided_by, decided_on } = decision;
	check(
		decision.activated === true &&
			decided_by === 'Pam' &&
			decision.decision.trim().length >= 20 &&
			/^\d{4}-\d\d-\d\d$/.test(decided_on) &&
			new Date(decided_on).toISOString().slice(0, 10) === decided_on &&
			decision.table_sha256 === sha256
	);
	const { leads, not_qualified_leads: refused, schema, kind } = source;
	check(
		schema === 'operational-cone-table/1' &&
			kind === 'extratropical' &&
			source.status === 'built_from_frozen_protocol_results' &&
			source.public_delivery_allowed === false &&
			source.step_hours === 6 &&
			source.maximum_lead_hours === 72 &&
			source.member_quorum === 2 &&
			source.scale_floor_km === 50 &&
			JSON.stringify(source.levels) === '[0.68,0.9]' &&
			JSON.stringify(source.member_seeds) === '[20260822,20260823,20260824]'
	);
	check(
		Array.isArray(leads) &&
			Array.isArray(refused) &&
			leads.length > 0 &&
			leads.length + refused.length === 12
	);
	for (const part of [leads, refused])
		check(part.every((row, i) => i === 0 || row.lead_hours > part[i - 1].lead_hours));
	const hours = new Set([...leads, ...refused].map((r) => r.lead_hours));
	for (let hour = 6; hour <= 72; hour += 6) check(hours.has(hour));
	for (const row of refused) {
		shape(row, 'lead_hours', 'reasons');
		check(
			Array.isArray(row.reasons) &&
				row.reasons.length > 0 &&
				row.reasons.every((x) => typeof x === 'string' && x.length > 0)
		);
	}
	for (const row of leads) {
		shape(row, 'lead_hours', 'factors', 'under_covered');
		const { factors, under_covered } = row;
		shape(factors, '0.68', '0.9');
		shape(under_covered, '0.68', '0.9');
		check(
			radius(factors['0.68']) &&
				radius(factors['0.9']) &&
				factors['0.68'] <= factors['0.9'] &&
				typeof under_covered['0.68'] === 'boolean' &&
				typeof under_covered['0.9'] === 'boolean'
		);
	}
	return {
		leads,
		ref: { schema, kind, qualified: true, enabled_by: decided_by + ', ' + decided_on, sha256 }
	};
}
export type VerifiedTable = ReturnType<typeof verifiedTable>;

// Les pistes ont déjà été contrôlées de t0 jusqu'à leur fin, à pas de six heures.
export function checkCone(
	cone: StormCone,
	members: { track: (Position & { valid_time: string })[] }[],
	table?: VerifiedTable
) {
	if (!table) {
		shape(cone, 'available', 'reason');
		check(cone.available === false && cone.reason === lockedReason);
		return;
	}
	if (cone.available === true) {
		shape(cone, 'available', 'table', 'entries');
		shape(cone.table, ...Object.keys(table.ref));
		for (const key of Object.keys(table.ref) as (keyof Ref)[])
			check(cone.table[key] === table.ref[key]);
		check(Array.isArray(cone.entries) && cone.entries.length > 0 && cone.entries.length <= 12);
	} else {
		shape(cone, 'available', 'reason');
		check(cone.available === false && cone.reason === noEntry);
	}
	let index = 0;
	for (const row of table.leads) {
		const points = members.map((m) => m.track[row.lead_hours / 6]).filter(Boolean);
		if (points.length < 2) continue;
		const { centre, scale } = memberCentre(points);
		// Python et JS peuvent arrondir de part et d'autre d'une borne, même pour
		// trois points identiques. Seule la présence de l'entrée est alors ambiguë.
		// Le centre fourni reste soumis aux bornes strictes ci-dessous.
		const margin = Math.min(centre.lat - 25, 72 - centre.lat, centre.lon + 45, 40 - centre.lon);
		const rounding = 180 * Number.EPSILON; // moins de 4 × 10⁻¹⁴ degré
		const entry = cone.available ? cone.entries[index] : undefined;
		if (margin < -rounding || (margin <= rounding && entry?.lead_hours !== row.lead_hours))
			continue;
		check(entry);
		index++;
		shape(
			entry,
			'lead_hours',
			'valid_time',
			'available_members',
			'centre',
			'radius_km',
			'under_covered'
		);
		shape(entry.centre, 'lat', 'lon');
		shape(entry.radius_km, ...levels);
		shape(entry.under_covered, ...levels);
		check(
			entry.lead_hours === row.lead_hours &&
				entry.valid_time === points[0].valid_time &&
				entry.available_members === points.length
		);
		const { lat, lon } = entry.centre;
		check(
			Number.isFinite(lat) &&
				Number.isFinite(lon) &&
				lat >= 25 &&
				lat <= 72 &&
				lon >= -45 &&
				lon <= 40 &&
				Math.abs(lat - centre.lat) < 1e-10 &&
				Math.abs(lon - centre.lon) < 1e-10
		);
		check(entry.radius_km['0.68'] <= entry.radius_km['0.90']);
		for (const level of levels) {
			const key = level === '0.90' ? '0.9' : '0.68';
			const expected = row.factors[key] * scale;
			const actual = entry.radius_km[level];
			// Écart d'arrondi entre les deux implémentations WGS84. Zéro reste exact.
			check(
				Number.isFinite(expected) &&
					radius(actual) &&
					Math.abs(actual - expected) <= expected * 1e-10 &&
					entry.under_covered[level] === row.under_covered[key]
			);
		}
	}
	check(!cone.available || cone.entries.length === index);
}

// Seules les sections contrôlées sont utiles au dessin. Une annexe publique
// ne contient ni la table privée ni l'identité de la personne qui l'a validée.
export type ConeSections =
	Extract<StormCone, { available: false }> | { available: true; entries: Entry[] };

export function coneAt(cone: ConeSections, hour: number) {
	return cone.available ? cone.entries.find((e) => e.lead_hours === hour) : undefined;
}

// Seulement la section de l'échéance choisie. Ni interpolation ni enveloppe entre deux dates.
export function coneFeatures(cone: ConeSections, hour: number) {
	const features: GeoJSON.Feature[] = [];
	const entry = coneAt(cone, hour);
	if (!entry) return features;
	for (const level of levels) {
		const km = entry.radius_km[level];
		if (km > 0)
			features.push({
				type: 'Feature',
				properties: { cone: level },
				geometry: { type: 'LineString', coordinates: contour(entry.centre, km) }
			});
	}
	features.push({
		type: 'Feature',
		properties: { cone: 'centre' },
		geometry: { type: 'Point', coordinates: [entry.centre.lon, entry.centre.lat] }
	});
	return features;
}
