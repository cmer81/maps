import { expect, test } from 'vitest';

import { frame, mention, readStorms } from '../weather-ai/storms';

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
	official_reference: { url: 'https://vigilance.meteofrance.fr/' }
};
const base = {
	...common,
	system_family: 'midlatitude_storm',
	product_id: 'europe-storm-tracks',
	schema_version: 'storm-tracks-product/1.1.0',
	storms: []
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
async function pair(w = wind(), t: object = base) {
	const bytes = new TextEncoder().encode(JSON.stringify(w));
	const sha256 = Buffer.from(await crypto.subtle.digest('SHA-256', bytes)).toString('hex');
	const doc = JSON.stringify({
		...t,
		strong_wind: {
			available: true,
			sha256,
			product_id: w.product_id,
			schema_version: w.schema_version
		}
	});
	return { doc, bytes };
}
test('échéance 72 h, ordre sud-ouest et seuil', async () => {
	const { doc, bytes } = await pair();
	const run = await readStorms(doc, bytes);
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
	bytes[0] = 0;
	await expect(readStorms(doc, bytes)).rejects.toThrow();
});
test('refuse mélange, grille incohérente, activation ou cône', async () => {
	const w = wind();
	w.leads[0].members_above[100][4] = 1;
	for (const p of [
		await pair(w),
		await pair(wind(), { ...base, run_id: 'autre' }),
		await pair(wind(), { ...base, public_delivery_allowed: true }),
		await pair(wind(), { ...base, storms: [{ cone: { available: true } }] })
	]) {
		await expect(readStorms(p.doc, p.bytes)).rejects.toThrow();
	}
});
