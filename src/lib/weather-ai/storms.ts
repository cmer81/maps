// Lecture privée des sorties de scripts.storms.private_cycle. Aucune requête au portail.
export const mention =
	'Produit expérimental. La vigilance météorologique de Météo-France est la seule référence officielle.';
export const phases = {
	extratropical: 'à cœur froid',
	hybrid: 'hybride',
	tropical: 'd’aspect tropical'
};
export const palette = ['#134c66', '#7e3686', '#963c24'];
export const scale = ['transparent', '#91c9c4', '#38969f', '#254774'];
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
type Storm = {
	storm_id: string;
	official_name: null;
	public_term: string;
	cone: { available: boolean };
	members: { member: number; seed: number; track: Point[] }[];
};
type Lead = {
	lead_hours: number;
	valid_time: string;
	members_available: number;
	members_above: Record<number, number[]>;
};
export type StormRun = { storms: Storm[]; leads: Lead[]; init: string };
function check(ok: unknown): asserts ok {
	if (!ok) throw new Error('Produits incompatibles ou incomplets');
}
function bounded(x: number, min: number, max: number) {
	return Number.isFinite(x) && x >= min && x <= max;
}
export async function readStorms(text: string, bytes: Uint8Array<ArrayBuffer>): Promise<StormRun> {
	const t = JSON.parse(text);
	const digest = await crypto.subtle.digest('SHA-256', bytes);
	const hash = Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('');
	check(t.strong_wind.available === true && t.strong_wind.sha256 === hash);
	const w = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
	check(
		t.schema_version === 'storm-tracks-product/1.1.0' &&
			t.product_id === 'europe-storm-tracks' &&
			t.system_family === 'midlatitude_storm'
	);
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
			new Set(storms.map((s) => s.storm_id)).size === storms.length
	);
	for (const storm of storms) {
		// Le producteur privé ne rattache aucun nom. Une évolution exige une revue.
		check(
			/^wai-etc:\d{10}:[1-4]$/.test(storm.storm_id) &&
				storm.public_term === 'dépression' &&
				storm.official_name === null &&
				storm.cone.available === false
		);
		check(Array.isArray(storm.members) && storm.members.length === 3);
		for (const [i, m] of storm.members.entries()) {
			check(
				m.member === i &&
					m.seed === 20260822 + i &&
					Array.isArray(m.track) &&
					m.track.length > 0 &&
					m.track.length <= 13
			);
			for (const [k, p] of m.track.entries()) {
				check(
					p.lead_hours === k * 6 &&
						p.valid_time === valid(k * 6) &&
						bounded(p.lat, 25, 72) &&
						bounded(p.lon, -45, 40)
				);
				check(
					bounded(p.mslp_min_hpa, 800, 1090) &&
						(p.structure_label === null || Object.hasOwn(phases, p.structure_label))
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
	}
	return { storms, leads, init: t.init_time };
}

export function frame(run: StormRun, hour: number, threshold: number): GeoJSON.FeatureCollection {
	const features: GeoJSON.Feature[] = [];
	const lead = run.leads.find((l) => l.lead_hours === hour);
	check(lead && [60, 80, 100].includes(threshold));
	lead.members_above[threshold].forEach((count, i) => {
		if (!count) return;
		const x = (i % 86) - 45.5,
			y = Math.floor(i / 86) + 24.5;
		features.push({
			type: 'Feature',
			properties: { count },
			geometry: {
				type: 'Polygon',
				coordinates: [
					[
						[x, y],
						[x + 1, y],
						[x + 1, y + 1],
						[x, y + 1],
						[x, y]
					]
				]
			}
		});
	});
	for (const storm of run.storms)
		for (const m of storm.members) {
			const path = m.track.filter((p) => p.lead_hours <= hour).map((p) => [p.lon, p.lat]);
			const properties = { color: palette[m.member] };
			if (path.length > 1)
				features.push({
					type: 'Feature',
					properties,
					geometry: { type: 'LineString', coordinates: path }
				});
			if (m.track[hour / 6])
				features.push({
					type: 'Feature',
					properties,
					geometry: { type: 'Point', coordinates: path[path.length - 1] }
				});
		}
	return { type: 'FeatureCollection', features };
}
