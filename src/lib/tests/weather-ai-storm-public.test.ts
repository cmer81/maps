import { get } from 'svelte/store';

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
	weatherAiCones,
	weatherAiRun,
	weatherAiStatus,
	weatherAiStorms
} from '$lib/stores/weather-ai';

import { getWeatherAiApiUrl } from '$lib/runtime-env';
import { type Catalog, dataUrl } from '$lib/weather-ai/api';
import { CATALOG_POLL_MS, refresh, useWeatherAi } from '$lib/weather-ai/controller';
import { loadPublicStorms, prepareRun } from '$lib/weather-ai/loader';
import { verifiedTable } from '$lib/weather-ai/storm-cones';
import { mountStorms, stormGeometry, stormView } from '$lib/weather-ai/storm-map';
import * as european from '$lib/weather-ai/storm-public';

import { INIT_TIME, MSLP_ID, RUN_ID, SNAPSHOT_ID, catalog, runs } from './weather-ai-fixtures';

const base = getWeatherAiApiUrl();
const snapshot = SNAPSHOT_ID + 'a'.repeat(52);
const product = 'europe-storms-public';
const url = dataUrl(base, product, INIT_TIME);
const mention =
	'Produit expérimental. La vigilance météorologique de Météo-France est la seule référence officielle.';
const pin = 'b'.repeat(64);
const digest = (raw: string) => createHash('sha256').update(raw).digest('hex');
const valid = (hours: number) =>
	new Date(Date.parse(INIT_TIME) + hours * 3600000).toISOString().replace('.000Z', 'Z');
const hours = Array.from({ length: 12 }, (_, i) => (i + 1) * 6);
const decision = (table_sha256: string) => ({
	activated: true,
	table_sha256,
	decided_by: 'Pam',
	decided_on: '2026-01-02',
	decision: 'Décision fictive réservée aux tests unitaires'
});
const table = verifiedTable(
	{
		schema: 'operational-cone-table/1',
		kind: 'extratropical',
		status: 'built_from_frozen_protocol_results',
		public_delivery_allowed: false,
		member_seeds: [20260822, 20260823, 20260824],
		member_quorum: 2,
		step_hours: 6,
		maximum_lead_hours: 72,
		scale_floor_km: 50,
		levels: [0.68, 0.9],
		leads: [
			{
				lead_hours: 6,
				factors: { '0.68': 1, '0.9': 2 },
				under_covered: { '0.68': false, '0.9': true }
			}
		],
		not_qualified_leads: hours.slice(1).map((lead_hours) => ({ lead_hours, reasons: ['test'] }))
	},
	pin,
	decision(pin)
);

function document() {
	const members = [0, 1, 2].map((member) => ({
		member,
		end_reason: 'lost',
		track: [0, 6, 12].map((lead_hours) => ({
			lead_hours,
			valid_time: valid(lead_hours),
			lat: 50,
			lon: -20,
			mslp_min_hpa: 990,
			deepening_24h_hpa: null,
			max_wind10_kmh: lead_hours ? 100 : null,
			structure_label: lead_hours ? 'hybrid' : null
		}))
	}));
	const cone = {
		available: true,
		entries: [
			{
				lead_hours: 6,
				valid_time: valid(6),
				available_members: 3,
				centre: { lat: 50, lon: -20 },
				radius_km: { '0.68': 50, '0.90': 100 },
				under_covered: { '0.68': false, '0.90': true }
			}
		]
	};
	const system = {
		storm_id: 'wai-etc:2026101800:1',
		public_term: 'dépression',
		official_name: null as { name: string; named_by: string } | null,
		members,
		presence: [0, 6, 12].map((lead_hours) => ({ lead_hours, members: 3 })),
		cone
	};
	const cells = (n: number) => Array<number>(48 * 86).fill(n);
	return {
		schema_version: 'europe-storms-public-product/1.0.0',
		product_id: product,
		run_id: RUN_ID,
		init_time: INIT_TIME,
		snapshot_id: snapshot,
		experimental: true,
		alert_authority: false,
		public_delivery_allowed: true,
		system_family: 'midlatitude_storm',
		mention,
		official_reference: {
			label: 'Vigilance météorologique de Météo-France',
			url: 'https://vigilance.meteofrance.fr/'
		},
		domain: { lat_min: 25, lat_max: 72, lon_min: -45, lon_max: 40 },
		member_count: 3,
		step_hours: 6,
		maximum_lead_hours: 72,
		calibration: {
			kind: 'extratropical',
			status: 'qualified_leads_only',
			table_sha256: pin,
			member_quorum: 2,
			levels: ['0.68', '0.90'],
			qualified_lead_hours: [6]
		},
		storms: [system],
		wind: {
			variable: '10m_wind_speed',
			grid: {
				resolution_deg: 1,
				lat_first: 25,
				lat_last: 72,
				nlat: 48,
				lon_first: -45,
				lon_last: 40,
				nlon: 86,
				order: 'lat_major_ascending'
			},
			thresholds_kmh: [60, 80, 100],
			leads: hours.map((lead_hours) => ({
				lead_hours,
				valid_time: valid(lead_hours),
				members_available: 3,
				members_above: { 60: cells(2), 80: cells(1), 100: cells(0) }
			}))
		}
	};
}

function fixture(doc = document()) {
	const raw = JSON.stringify(doc);
	const entry = {
		product_id: product,
		run_id: RUN_ID,
		snapshot_id: snapshot,
		valid_time: INIT_TIME,
		sha256: digest(raw),
		table_sha256: pin,
		experimental: true,
		license_notice: european.PUBLIC_STORM_LICENSE,
		attribution: european.PUBLIC_STORM_ATTRIBUTION,
		mention
	};
	const root = catalog([MSLP_ID], { storms: entry });
	for (const p of root.produits) p.snapshot_id = snapshot;
	const list = runs();
	list.runs[0].snapshot_id = snapshot;
	return { root, entry, raw, list };
}

function enable() {
	vi.stubEnv('VITE_WEATHER_AI_STORMS', 'on');
	vi.spyOn(european, 'reviewedPublicTable').mockReturnValue(table);
}
function portal() {
	const state = { ...fixture(), data: () => Promise.resolve(new Response(state.raw)) };
	const request = vi.fn(async (path: string) => {
		if (path === base + '/products') return Response.json(state.root);
		if (path === base + '/runs') return Response.json(state.list);
		if (path === url) return state.data();
		throw new Error('URL imprévue ' + path);
	});
	vi.stubGlobal('fetch', request);
	return { state, request };
}
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	weatherAiRun.set(undefined);
	weatherAiStorms.set(null);
	weatherAiCones.set(null);
});

describe('Tempêtes européennes publiques', () => {
	it('n’effectue aucun GET sans double activation, sans entrée courante ou sur la seule indication du précédent', async () => {
		const { state, request } = portal();
		expect(european.reviewedPublicTable()).toBeNull();
		await refresh();
		vi.stubEnv('VITE_WEATHER_AI_STORMS', 'on');
		await refresh();
		enable();
		vi.stubEnv('VITE_WEATHER_AI_STORMS', 'off');
		await refresh();
		vi.stubEnv('VITE_WEATHER_AI_STORMS', 'on');
		Object.assign(state.root, { storms_previous: state.entry, storms: null });
		await refresh();
		delete state.root.storms;
		await refresh();
		expect(request.mock.calls.filter(([u]) => u.includes(product))).toEqual([]);
		expect(get(weatherAiStorms)).toBeNull();
	});
	it('ajoute, remplace et retire la paire au même run, sans changer les produits principaux', async () => {
		enable();
		const { state, request } = portal();
		state.root.storms = null;
		await refresh();
		const active = get(weatherAiRun);
		expect(active?.available[0].productId).toBe(MSLP_ID);
		state.root.storms = state.entry;
		await refresh();
		await vi.waitFor(() => expect(get(weatherAiStorms)?.sha256).toBe(state.entry.sha256));
		expect(request).toHaveBeenCalledWith(
			base + '/products',
			expect.objectContaining({ cache: 'no-store' })
		);
		expect(get(weatherAiStorms)?.leads).toHaveLength(12);
		expect(get(weatherAiStorms)?.storms[0].cone).toEqual(document().storms[0].cone);
		expect(request).toHaveBeenCalledWith(
			url,
			expect.objectContaining({ cache: 'no-store', credentials: 'omit', redirect: 'error' })
		);
		const empty = document();
		empty.storms = [];
		Object.assign(state, fixture(empty));
		await refresh();
		await vi.waitFor(() => expect(get(weatherAiStorms)?.storms).toEqual([]));
		expect(get(weatherAiStorms)?.leads).toHaveLength(12);
		delete state.root.storms;
		await refresh();
		expect(get(weatherAiStorms)).toBeNull();
		expect(get(weatherAiRun)).toBe(active);
		expect(get(weatherAiStatus).state).toBe('ready');
	});
	it('réévalue une entrée identique à cinq minutes et retire les deux couches dès le retrait', async () => {
		enable();
		vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
		const { state, request } = portal();
		const release = useWeatherAi();
		try {
			expect(CATALOG_POLL_MS).toBe(300000);
			await vi.waitFor(() => expect(get(weatherAiStorms)).not.toBeNull());
			const previous = get(weatherAiStorms);
			const seen: boolean[] = [];
			const stop = weatherAiStorms.subscribe((pair) => seen.push(pair !== null));
			try {
				await vi.advanceTimersByTimeAsync(CATALOG_POLL_MS);
				await vi.waitFor(() =>
					expect(request.mock.calls.filter(([u]) => u === url)).toHaveLength(2)
				);
				await vi.waitFor(() => expect(get(weatherAiStorms)).not.toBe(previous));
				expect(seen).not.toContain(false);
			} finally {
				stop();
			}
			state.root.storms = null;
			await vi.advanceTimersByTimeAsync(CATALOG_POLL_MS);
			await vi.waitFor(() => expect(get(weatherAiStorms)).toBeNull());
		} finally {
			release();
		}
	});
	it('élimine les retours tardifs après retrait, arrêt ou changement de run', async () => {
		enable();
		const { state } = portal();
		let done!: (resp: Response) => void;
		state.data = () =>
			new Promise<Response>((resolve) => {
				done = resolve;
			});
		const release = useWeatherAi();
		await vi.waitFor(() => expect(done).toBeDefined());
		state.root.storms = null;
		await refresh();
		const cancelled = vi.fn();
		done(new Response(new ReadableStream({ cancel: cancelled })));
		await vi.waitFor(() => expect(cancelled).toHaveBeenCalled());
		expect(get(weatherAiStorms)).toBeNull();
		state.root.storms = state.entry;
		state.data = async () => new Response(state.raw);
		await refresh();
		await vi.waitFor(() => expect(get(weatherAiStorms)).not.toBeNull());
		state.root.run_id = 'autre-run';
		for (const p of state.root.produits) p.run_id = 'autre-run';
		await refresh();
		expect(get(weatherAiStorms)).toBeNull();
		expect(get(weatherAiRun)?.runId).toBe('autre-run');
		release();
		expect(get(weatherAiStorms)).toBeNull();
	});
	it('refuse le même run dont les produits actifs ont changé de snapshot et vide le magasin à l’arrêt', async () => {
		enable();
		const { state, request } = portal();
		const release = useWeatherAi();
		try {
			await vi.waitFor(() => expect(get(weatherAiStorms)).not.toBeNull());
			state.root.produits.forEach((p) => (p.snapshot_id = snapshot.slice(0, -1) + 'b'));
			await refresh();
			expect(get(weatherAiStorms)).toBeNull();
			expect(request.mock.calls.filter(([u]) => u === url)).toHaveLength(1);
			expect(get(weatherAiRun)?.snapshotId).toBe(snapshot);
			state.root.produits.forEach((p) => (p.snapshot_id = snapshot));
			await refresh();
			await vi.waitFor(() => expect(get(weatherAiStorms)).not.toBeNull());
		} finally {
			release();
		}
		expect(get(weatherAiStorms)).toBeNull();
	});
	// Les deux premières lignes reproduisent les métadonnées publiques des récurrents
	// du 23 décembre. Toutes les valeurs météorologiques restent synthétiques.
	it.each([
		[
			'2026-12-23T12:00:00Z',
			'2026-12-23',
			'2026-12-23T20:46:51Z',
			'af98ed93d5827ab6f14048f853e4473b961ed2dd8ed89af1bac46a60903bb7c5'
		],
		[
			'2026-12-23T18:00:00Z',
			'2026-12-24',
			'2026-12-24T01:12:04Z',
			'30bd2361d14e58be2748e8b17cf36e67d9541c455ea4096e0aac4744f05e9c2b'
		],
		['2026-12-31T18:00:00Z', '2027-01-02', '2027-01-02T01:12:04Z', 'a'.repeat(64)]
	])(
		'conserve l’analyse %s pour la partition UTC %s',
		async (init, run_date, published_at, hash) => {
			enable();
			const d = document();
			d.init_time = init;
			d.snapshot_id = 'wn2-input-set-sha256-' + hash;
			d.run_id = 'wn2-oper-' + init.replace(/[-:]/g, '') + '-' + hash.slice(0, 12);
			const system = d.storms[0];
			system.storm_id = 'wai-etc:' + init.replace(/[-T:]/g, '').slice(0, 10) + ':1';
			for (const rows of [
				d.wind.leads,
				system.cone.entries,
				...system.members.map((m) => m.track)
			]) {
				for (const row of rows)
					row.valid_time = new Date(Date.parse(init) + row.lead_hours * 3600000)
						.toISOString()
						.replace('.000Z', 'Z');
			}
			const { root, entry, raw } = fixture(d);
			const identity = { run_id: d.run_id, snapshot_id: d.snapshot_id };
			Object.assign(entry, identity, { valid_time: init });
			Object.assign(root, { run_id: d.run_id, run_date, published_at });
			for (const [i, p] of root.produits.entries())
				Object.assign(p, identity, { valid_time: d.wind.leads[i].valid_time });
			const request = vi.fn(async () => new Response(raw));
			vi.stubGlobal('fetch', request);
			const run = {
				runId: d.run_id,
				snapshotId: d.snapshot_id,
				initTime: init,
				publishedAt: published_at,
				available: [],
				ignored: [],
				loaded: {}
			};
			const pair = await loadPublicStorms(base, run, root, new AbortController().signal);
			expect(pair?.init).toBe(init);
			expect(pair?.leads[0].valid_time).toBe(d.wind.leads[0].valid_time);
			expect(request).toHaveBeenCalledExactlyOnceWith(
				dataUrl(base, product, init),
				expect.anything()
			);
		}
	);
	it('refuse une partition hors de J à J+2 ou non canonique avant tout téléchargement', async () => {
		enable();
		const { state, request } = portal();
		const run = await prepareRun(base, state.root, [], undefined);
		for (const run_date of [
			'2026-10-17',
			'2026-10-21',
			'2026-10-32',
			'20261019',
			'2026-10-19\n',
			'2026-10-19T00:00:00Z',
			'2026-10-019'
		]) {
			await expect(
				loadPublicStorms(base, run, { ...state.root, run_date }, new AbortController().signal)
			).rejects.toThrow();
		}
		expect(request.mock.calls.filter(([u]) => u === url)).toHaveLength(0);
	});
	it('refuse les écarts de catalogue avant lecture du document', async () => {
		enable();
		const { state, request } = portal();
		const run = await prepareRun(base, state.root, [], undefined);
		for (const diff of [
			{ product_id: 'autre' },
			{ run_id: 'autre' },
			{ snapshot_id: 'autre' },
			{ valid_time: valid(6) },
			{ experimental: false },
			{ sha256: 'erreur' },
			{ table_sha256: 'a'.repeat(64) },
			{ mention: '' },
			{ license_notice: 'autre' },
			{ attribution: 'autre' },
			{ uri: 's3://secret' }
		]) {
			const changed: Catalog = { ...state.root, storms: { ...state.entry, ...diff } };
			await expect(
				loadPublicStorms(base, run, changed, new AbortController().signal)
			).rejects.toThrow();
		}
		expect(request.mock.calls.filter(([u]) => u === url)).toHaveLength(0);
	});
	it('vérifie les octets avant le JSON et refuse un document surdimensionné ou partiel', async () => {
		enable();
		const { state } = portal();
		const run = await prepareRun(base, state.root, [], undefined);
		for (const response of [
			new Response(state.raw + ' '),
			new Response('x'.repeat(1048577)),
			new Response(state.raw, { status: 206 }),
			new Response(null, { status: 404 })
		]) {
			state.data = async () => response;
			await expect(
				loadPublicStorms(base, run, state.root, new AbortController().signal)
			).rejects.toThrow();
		}
	});
	it('isole une indisponibilité du produit, puis celle du catalogue', async () => {
		enable();
		const { state, request } = portal();
		await refresh();
		await vi.waitFor(() => expect(get(weatherAiStorms)).not.toBeNull());
		state.data = async () => new Response(null, { status: 503 });
		await refresh();
		await vi.waitFor(() => expect(get(weatherAiStorms)).toBeNull());
		expect(get(weatherAiStatus).state).toBe('ready');
		state.data = async () => new Response(state.raw);
		await refresh();
		await vi.waitFor(() => expect(get(weatherAiStorms)).not.toBeNull());
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		request.mockRejectedValueOnce(new Error('hors ligne'));
		await refresh();
		expect(get(weatherAiStorms)).toBeNull();
		expect(get(weatherAiStatus).state).toBe('error');
		expect(get(weatherAiRun)?.runId).toBe(RUN_ID);
	});
});

describe('Contrat public Weather AI', () => {
	const changes: Record<string, (d: ReturnType<typeof document>) => unknown> = {
		'produit privé': (d) => (d.product_id = 'europe-storm-tracks'),
		version: (d) => (d.schema_version += '0'),
		run: (d) => (d.run_id += '0'),
		snapshot: (d) => (d.snapshot_id += '0'),
		analyse: (d) => (d.init_time = valid(6)),
		expérimental: (d) => (d.experimental = false),
		autorité: (d) => (d.alert_authority = true),
		diffusion: (d) => (d.public_delivery_allowed = false),
		mention: (d) => (d.mention = 'attention'),
		référence: (d) => (d.official_reference.url += 'x'),
		domaine: (d) => (d.domain.lon_max = 41),
		horizon: (d) => (d.maximum_lead_hours = 78),
		famille: (d) => (d.system_family = 'cyclone'),
		grille: (d) => (d.wind.grid.nlat = 49),
		seuils: (d) => d.wind.thresholds_kmh.reverse(),
		dénominateur: (d) => (d.wind.leads[0].members_available = 2),
		'effectif croissant': (d) => (d.wind.leads[0].members_above[100][0] = 2),
		'effectif fractionnaire': (d) => (d.wind.leads[0].members_above[80][0] = 0.5),
		'effectif hors bornes': (d) => (d.wind.leads[0].members_above[60][0] = 4),
		'cellule manquante': (d) => d.wind.leads[11].members_above[60].pop(),
		'pas du vent': (d) => (d.wind.leads[3].valid_time = valid(30)),
		'vent tronqué': (d) => d.wind.leads.pop(),
		table: (d) => (d.calibration.table_sha256 = 'e'.repeat(64)),
		qualification: (d) => d.calibration.qualified_lead_hours.push(12),
		quorum: (d) => (d.calibration.member_quorum = 1),
		niveaux: (d) => (d.calibration.levels[1] = '0.9'),
		pistes: (d) => d.storms[0].members.pop(),
		'identifiant doublé': (d) => d.storms.push(d.storms[0]),
		'amorce future': (d) => (d.storms[0].storm_id = 'wai-etc:2026101806:1'),
		'ancien identifiant sans nom': (d) => (d.storms[0].storm_id = 'ecmwf-tf:2026:09L'),
		'tempête sans nom': (d) => (d.storms[0].public_term = 'tempête'),
		'nom de cyclone': (d) =>
			(d.storms[0].official_name = { name: 'Ouragan', named_by: 'Met Office' }),
		'nom étranger sur identifiant interne': (d) =>
			(d.storms[0].official_name = { name: 'Fictif', named_by: 'NHC' }),
		coordonnées: (d) => (d.storms[0].members[0].track[0].lon = -46),
		'pas de piste': (d) => (d.storms[0].members[0].track[1].lead_hours = 12),
		pression: (d) => (d.storms[0].members[0].track[0].mslp_min_hpa = 820),
		'vent initial': (d) => (d.storms[0].members[0].track[0].max_wind10_kmh = 60),
		structure: (d) => (d.storms[0].members[0].track[1].structure_label = 'ouragan'),
		'fin anticipée': (d) => (d.storms[0].members[0].end_reason = 'end_of_fields'),
		'fin inconnue': (d) => (d.storms[0].members[0].end_reason = 'unknown'),
		présence: (d) => (d.storms[0].presence[2].members = 2),
		'présence tronquée': (d) => d.storms[0].presence.pop(),
		'double piste': (d) => (d.storms[0].members[1].member = 0),
		'cône manquant': (d) => d.storms[0].cone.entries.pop(),
		'trou comblé': (d) =>
			d.storms[0].cone.entries.push({
				...d.storms[0].cone.entries[0],
				lead_hours: 12,
				valid_time: valid(12)
			}),
		'centre déplacé': (d) => (d.storms[0].cone.entries[0].centre.lon += 0.1),
		rayon: (d) => (d.storms[0].cone.entries[0].radius_km['0.90'] += 0.1),
		'sous-couverture': (d) => (d.storms[0].cone.entries[0].under_covered['0.90'] = false),
		'table privée': (d) => Object.assign(d.storms[0].cone, { table: {} }),
		graine: (d) => Object.assign(d.storms[0].members[0], { seed: 42 }),
		'provenance privée': (d) => Object.assign(d, { uri: 's3://secret' })
	};
	it.each(Object.keys(changes))(
		'refuse %s quand bien même le catalogue a reçu le nouveau condensat',
		(key) => {
			const d = document();
			changes[key](d);
			expect(() => european.validatePublicStorms(d, fixture(d).entry, table)).toThrow();
		}
	);
	it('vérifie la table annoncée aussi lors du contrôle direct de la projection', () => {
		const doc = document();
		expect(() =>
			european.validatePublicStorms(
				doc,
				{ ...fixture(doc).entry, table_sha256: 'f'.repeat(64) },
				table
			)
		).toThrow();
	});
	it('contrôle le creusement à 24 heures et la fin à 72 heures dans les deux sens', () => {
		const doc = document(),
			s = doc.storms[0],
			m = s.members[0];
		const t = m.track as (Omit<(typeof m.track)[number], 'deepening_24h_hpa'> & {
			deepening_24h_hpa: number | null;
		})[];
		for (const h of hours.slice(2)) {
			s.presence.push({ lead_hours: h, members: 1 });
			t.push({
				...m.track[1],
				lead_hours: h,
				valid_time: valid(h),
				deepening_24h_hpa: h < 24 ? null : 0
			});
		}
		m.end_reason = 'end_of_fields';
		expect(european.validatePublicStorms(doc, fixture(doc).entry, table).storms).toHaveLength(1);
		m.end_reason = 'lost';
		expect(() => european.validatePublicStorms(doc, fixture(doc).entry, table)).toThrow();
		m.end_reason = 'end_of_fields';
		t[4].deepening_24h_hpa = 1;
		expect(() => european.validatePublicStorms(doc, fixture(doc).entry, table)).toThrow();
	});
	it('accepte les trois pistes présentes à t0 puis sous quorum et un ex-cyclone sans lui attribuer le terme tempête', () => {
		const d = document(),
			s = d.storms[0];
		s.official_name = { name: 'Fictif', named_by: 'NHC' };
		s.storm_id = 'ecmwf-tf:2026:09L';
		for (const m of s.members.slice(1)) m.track.splice(1);
		for (const p of s.presence.slice(1)) p.members = 1;
		Object.assign(s, {
			cone: { available: false, reason: 'no_qualified_lead_with_quorum_and_centre_in_domain' }
		});
		expect(european.validatePublicStorms(d, fixture(d).entry, table).storms).toEqual([s]);
		s.public_term = 'tempête';
		expect(() => european.validatePublicStorms(d, fixture(d).entry, table)).toThrow();
		s.official_name.named_by = 'Météo-France';
		expect(european.validatePublicStorms(d, fixture(d).entry, table).storms).toEqual([s]);
	});
});

// Recette croisée facultative, sans importer de documents ni de table dans l’application.
const contract = process.env.WAI_STORM_CONTRACT_DIR;
it.runIf(contract)(
	'relit les deux projections synthétiques du producteur, table et octets exacts',
	async () => {
		const read = (name: string) => readFileSync(contract + '/' + name, 'utf-8');
		const source = read('table-fictive.json'),
			hash = digest(source);
		vi.stubEnv('VITE_WEATHER_AI_STORMS', 'on');
		vi.spyOn(european, 'reviewedPublicTable').mockReturnValue(
			verifiedTable(JSON.parse(source), hash, decision(hash))
		);
		for (const prefix of ['', 'empty-']) {
			const raw = read(prefix + 'storms.json'),
				doc = JSON.parse(raw);
			const {
				products: [p]
			} = JSON.parse(read(prefix + 'storms-public-catalog.json'));
			const {
				product_id,
				run_id,
				snapshot_id,
				valid_time,
				sha256,
				experimental,
				license_notice,
				attribution
			} = p;
			const entry = {
				product_id,
				run_id,
				snapshot_id,
				valid_time,
				sha256,
				experimental,
				license_notice,
				attribution,
				mention,
				table_sha256: hash
			};
			const root = catalog([MSLP_ID], { run_id, run_date: valid_time.slice(0, 10), storms: entry });
			for (const item of root.produits) Object.assign(item, { run_id, snapshot_id });
			const run = {
				runId: run_id,
				snapshotId: snapshot_id,
				initTime: valid_time,
				publishedAt: root.published_at,
				available: [],
				ignored: [],
				loaded: {}
			};
			vi.stubGlobal('fetch', async () => new Response(raw));
			const validated = await loadPublicStorms(base, run, root, new AbortController().signal);
			expect(validated?.storms).toEqual(doc.storms);
			expect(validated?.leads).toHaveLength(12);
			if (!prefix) {
				doc.storms[0].members[0].end_reason = 'lost';
				expect(() =>
					european.validatePublicStorms(
						doc,
						entry,
						verifiedTable(JSON.parse(source), hash, decision(hash))
					)
				).toThrow();
			}
		}
	}
);

describe('Superpositions européennes', () => {
	const options = { tracks: true, wind: true, threshold: 80 };
	const now = Date.parse(INIT_TIME) + 3600000;
	const normal = () => {
		const { entry } = fixture();
		const pair = european.validatePublicStorms(document(), entry, table);
		return { pair, run: { runId: RUN_ID, snapshotId: snapshot, initTime: INIT_TIME } };
	};
	it('refuse la démo, les changements de cycle et de table, les dates hors champ et les données expirées', () => {
		const { pair, run } = normal();
		const draw = () => stormView(pair, run, valid(6), options, now);
		expect(draw()).toBeUndefined();
		enable();
		expect(draw()?.hour).toBe(6);
		for (const invalid of [
			{ demo: true as const },
			{ runId: 'other' },
			{ snapshotId: 'other' },
			{ initTime: valid(6) }
		])
			expect(stormView(pair, { ...run, ...invalid }, valid(6), options, now)).toBeUndefined();
		for (const v of [undefined, valid(0), valid(7), valid(78)])
			expect(stormView(pair, run, v, options, now)).toBeUndefined();
		for (const config of [
			{ ...options, threshold: 0 },
			{ ...options, tracks: false, wind: false }
		])
			expect(stormView(pair, run, valid(6), config, now)).toBeUndefined();
		expect(
			stormView({ ...pair, tableSha256: 'c'.repeat(64) }, run, valid(6), options, now)
		).toBeUndefined();
		expect(stormView(pair, run, valid(72), options, Date.parse(valid(72)) - 1)?.hour).toBe(72);
		expect(stormView(pair, run, valid(6), options, Date.parse(valid(72)))).toBeUndefined();
		vi.stubEnv('VITE_WEATHER_AI_STORMS', 'off');
		expect(draw()).toBeUndefined();
	});
	it('sépare le décompte du vent, les trois pistes et les seules sections qualifiées', () => {
		enable();
		const { pair, run } = normal();
		function draw(hour: number, change: Partial<typeof options> = {}) {
			const view = stormView(pair, run, valid(hour), { ...options, ...change }, now)!;
			return stormGeometry(view).features;
		}
		expect(draw(6, { tracks: false }).every((f) => f.properties?.count === 1)).toBe(true);
		expect(draw(6, { tracks: false, threshold: 60 })[0].properties).toEqual({ count: 2 });
		expect(draw(6, { tracks: false, threshold: 100 })).toEqual([]);
		const lines = draw(6, { wind: false });
		expect(lines.filter((f) => f.properties?.color)).toHaveLength(6);
		expect(lines.filter((f) => f.properties?.cone)).toHaveLength(3);
		expect(draw(12, { wind: false })).toHaveLength(6);
		expect(draw(18, { wind: false }).filter((f) => f.geometry.type === 'Point')).toHaveLength(0);
		pair.storms = [];
		expect(draw(24)).toHaveLength(48 * 86);
	});
	it('retire les couches et les écouteurs même pendant le chargement, sans effacer les cyclones', () => {
		enable();
		const { pair, run } = normal();
		const view = stormView(pair, run, valid(6), options, now)!;
		const layers = new Set(['tropical']);
		const events = new Map<string, (event?: { sourceId: string }) => void>();
		let ready = false,
			source = false;
		const m = {
			on: (k: string, fn: () => void) => events.set(k, fn),
			off: (k: string) => events.delete(k),
			isStyleLoaded: () => true,
			isSourceLoaded: () => ready,
			getSource: () => source,
			getLayer: (k: string) => layers.has(k),
			addSource: () => {
				source = true;
			},
			addLayer: (l: { id: string }) => layers.add(l.id),
			removeLayer: (k: string) => layers.delete(k),
			removeSource: () => {
				source = false;
			}
		};
		const update = vi.fn();
		const reject = vi.fn();
		const map = m as unknown as import('maplibre-gl').Map;
		const remove = mountStorms(map, view, update, reject);
		expect(source).toBe(true);
		expect(layers.size).toBe(1);
		const late = events.get('idle')!;
		ready = true;
		late();
		expect(update).toHaveBeenLastCalledWith(view);
		expect(layers.size).toBeGreaterThan(5);
		source = false;
		layers.clear();
		layers.add('tropical');
		ready = false;
		late();
		expect(update).toHaveBeenLastCalledWith(null);
		remove();
		ready = true;
		late();
		expect(source).toBe(false);
		expect([...layers]).toEqual(['tropical']);
		expect(events.size).toBe(0);
		expect(reject).not.toHaveBeenCalled();
		mountStorms(map, view, update, reject);
		const fail = events.get('error')!;
		fail({ sourceId: 'tropical' });
		expect(reject).not.toHaveBeenCalled();
		fail({ sourceId: 'weatherAiEuropeanStorms' });
		expect(reject).toHaveBeenCalledTimes(1);
		expect([...layers]).toEqual(['tropical']);
		expect(source).toBe(false);
		expect(events.size).toBe(0);
		expect(update).toHaveBeenLastCalledWith(null);
	});
});
