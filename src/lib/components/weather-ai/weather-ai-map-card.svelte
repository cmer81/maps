<script lang="ts">
	import { untrack } from 'svelte';

	import InfoIcon from '@lucide/svelte/icons/info';

	import { basemapTheme } from '$lib/stores/basemap-theme';
	import { map } from '$lib/stores/map';
	import { desktop, sidebarWidth } from '$lib/stores/preferences';
	import {
		weatherAiCones,
		weatherAiDisplayed,
		weatherAiFrame,
		weatherAiLayers,
		weatherAiLegend,
		weatherAiRun,
		weatherAiStatus,
		weatherAiStormOptions,
		weatherAiStormShown,
		weatherAiStorms,
		weatherAiTime
	} from '$lib/stores/weather-ai';

	import { CONES_MENTION, previousConesNotice } from '$lib/weather-ai/cones';
	import { useWeatherAi } from '$lib/weather-ai/controller';
	import { cardSummary } from '$lib/weather-ai/displayed';
	import { syncWeatherAiLayers } from '$lib/weather-ai/map-layers';
	import { mountStorms, stormExpiry, stormView } from '$lib/weather-ai/storm-map';

	import StormKey from './storm-key.svelte';
	import WeatherAiMentions from './weather-ai-mentions.svelte';

	// Légende flottante des superpositions Weather AI, visible dès qu'une est
	// active (panneau replié compris) : mentions obligatoires, run Weather AI
	// (distinct du run du modèle de fond) et échéance RÉELLEMENT affichée. Pas de
	// curseur propre : l'échéance suit la frise principale.
	const tropical = $derived(Object.values($weatherAiLayers).some(Boolean));
	const europe = $derived($weatherAiStormOptions.tracks || $weatherAiStormOptions.wind);
	const anyOn = $derived(tropical || europe);
	const withdrawn = $derived(europe && !tropical && !$weatherAiStorms);

	$effect(() => {
		const pair = $weatherAiStorms;
		if (!pair) return;
		const expire = () => {
			if (Date.now() >= stormExpiry(pair)) weatherAiStorms.set(null);
		};
		const timer = setTimeout(expire, Math.max(0, stormExpiry(pair) - Date.now()));
		document.addEventListener('visibilitychange', expire);
		return () => {
			clearTimeout(timer);
			document.removeEventListener('visibilitychange', expire);
		};
	});

	const euView = $derived.by(() => {
		const shown = $weatherAiDisplayed;
		if (shown && (shown.runId !== $weatherAiRun?.runId || shown.validTime !== $weatherAiTime))
			return;
		return stormView($weatherAiStorms, $weatherAiRun, $weatherAiTime, $weatherAiStormOptions);
	});
	const euKey = $derived(
		euView &&
			[euView.pair.sha256, euView.hour, euView.wind, euView.tracks, euView.threshold].join('|')
	);
	$effect(() => {
		const m = $map;
		if (!m || !euKey) return;
		const view = untrack(() => euView);
		if (view)
			return mountStorms(m, view, weatherAiStormShown.set, () => {
				weatherAiStorms.update((current) =>
					current?.sha256 === view.pair.sha256 ? null : current
				);
			});
	});

	// Une couche active (persistée) suffit à charger le run, onglet fermé ou non.
	$effect(() => {
		if (anyOn) return useWeatherAi();
	});

	// Toute évolution d'état (frise comprise, via weatherAiTime) se répercute sur la carte.
	$effect(() => {
		const _deps = [
			$map,
			$weatherAiLayers,
			$weatherAiRun,
			$weatherAiTime,
			$weatherAiCones,
			$basemapTheme
		];
		void syncWeatherAiLayers();
	});

	let infoOpen = $state(false);
	const summary = $derived(
		cardSummary(
			$weatherAiLegend,
			{ runId: $weatherAiRun?.runId, validTime: $weatherAiTime },
			$weatherAiStatus,
			Date.now(),
			$weatherAiFrame,
			$weatherAiRun?.initTime
		)
	);
	const outOfHorizon = $derived(summary.relation === 'before' || summary.relation === 'after');
	// Mention et calibration des cônes du slot réellement affiché (jamais ceux
	// d'un slot en chargement ou abandonné après un délai dépassé).
	const shownCones = $derived($weatherAiDisplayed?.cones);
	// Cônes du run précédent, gardés tant que ceux du run affiché sont en calcul.
	const previousCones = $derived(shownCones?.previous);
</script>

{#if anyOn}
	<div
		class="bg-glass/90 fixed top-[82px] z-40 w-[min(340px,calc(100vw-24px))] rounded-xl border border-white/15 px-3 py-2 text-white shadow-lg glass-blur transition-[left] duration-200 motion-reduce:transition-none"
		style="left: {(desktop.current ? $sidebarWidth : 0) + 12}px"
		role="region"
		aria-label="Superpositions expérimentales Weather AI"
	>
		<div class="flex items-center gap-2">
			<span
				class="rounded bg-amber-300 px-1.5 py-px text-[10px] font-bold tracking-wide text-slate-950 uppercase"
				>Expérimental</span
			>
			<span class="text-xs font-semibold"
				>{europe
					? tropical
						? 'Cyclones et dépressions'
						: 'Dépressions européennes'
					: 'Cyclones IA · Weather AI'}</span
			>
			<button
				type="button"
				class="-my-2 -mr-2 ml-auto inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-md text-white/60 hover:bg-white/10 hover:text-white"
				aria-label="Sources, attribution et licence"
				aria-expanded={infoOpen}
				onclick={() => (infoOpen = !infoOpen)}><InfoIcon class="size-4" /></button
			>
		</div>
		<p class="mt-1 text-[11px] leading-snug font-medium text-amber-100">
			Prévision expérimentale — ne remplace aucune alerte, vigilance ou bulletin officiel.
		</p>

		{#if $weatherAiStormShown}
			<StormKey view={$weatherAiStormShown} />
		{:else if europe && !$weatherAiStorms}
			<p class="text-xs text-amber-100" role="status">
				Couches européennes indisponibles pour ce cycle.
			</p>
			<button
				class="min-h-11 text-xs underline"
				type="button"
				onclick={() => weatherAiStormOptions.update((v) => ({ ...v, tracks: false, wind: false }))}
				>Désactiver les deux couches</button
			>
		{/if}

		{#if summary.shown?.demo}
			<p
				class="mt-1 rounded bg-violet-400/20 px-2 py-1 text-[11px] leading-snug text-violet-100"
				role="note"
			>
				Démonstration hors API : trajectoires archivées du run de référence (18/10/2026 00Z), cônes
				fictifs construits d'après le schéma. Pas une prévision en cours.
			</p>
		{/if}

		{#if summary.shown}
			<p class="mt-1.5 text-xs tabular-nums">
				<span class="text-white/60">Échéance Weather AI</span>
				<span class="font-semibold">{summary.shown.lead}</span>
				<span class="text-white/70">· {summary.shown.utc}</span>
				{#if summary.shown.elapsed}<span class="text-amber-200/80"> · écoulée</span>{/if}
			</p>
			<p class="break-all font-mono text-[10px] text-white/70" title={summary.shown.runId}>
				{summary.shown.runId}
			</p>
		{:else if !withdrawn && !summary.error && !outOfHorizon}
			<p class="mt-1 text-[11px] text-white/55">Chargement du run Weather AI…</p>
		{/if}

		{#if !withdrawn && summary.betweenShown}
			<p class="mt-1 text-[11px] leading-snug text-sky-200/90">
				L'heure de la frise tombe entre deux échéances Weather AI (pas de 6 h) : l'échéance
				précédente est affichée.
			</p>
		{:else if !withdrawn && outOfHorizon}
			<p class="mt-1 text-[11px] leading-snug text-sky-200/90">
				Heure de la frise hors de l'horizon Weather AI{summary.horizon
					? ` (${summary.horizon})`
					: ''} : aucune position affichée.
			</p>
		{/if}

		{#if !withdrawn && summary.requested && !summary.error}
			<p class="text-[11px] text-white/55 tabular-nums">
				Chargement de l'échéance demandée {summary.requested.lead} · {summary.requested.utc}{summary
					.requested.sameRun
					? ''
					: ` (nouveau run Weather AI ${summary.requested.runId})`}…
			</p>
		{/if}

		<!-- Erreur toujours visible, qu'un état soit affiché ou non (panneau replié compris). -->
		{#if summary.error}
			<p
				class="mt-1 rounded bg-red-500/15 px-2 py-1 text-[11px] leading-snug text-red-200"
				role="alert"
			>
				{summary.error}{#if summary.shown && summary.pending}
					Données affichées : {summary.shown.lead} · {summary.shown.utc} (run {summary.shown
						.runId}).{/if}{#if summary.requested}
					Échéance demandée {summary.requested.lead} · {summary.requested.utc} non affichée.{/if}
			</p>
		{/if}

		{#if shownCones && !previousCones}
			<p class="mt-1 text-[11px] leading-snug text-amber-100">{CONES_MENTION}</p>
			<p class="text-[10px] leading-snug text-white/50">
				Statut de calibration : <span class="font-mono break-all"
					>{shownCones.doc.calibration_status}</span
				>
			</p>
		{/if}

		{#if previousCones}
			<p
				class="mt-1 rounded bg-sky-400/15 px-2 py-1 text-[11px] leading-snug text-sky-100"
				role="note"
			>
				{previousConesNotice(previousCones)} Contour en pointillés.
			</p>
			<p class="mt-1 text-[11px] leading-snug text-amber-100">{CONES_MENTION}</p>
			<p class="text-[10px] leading-snug text-white/50">
				Statut de calibration (run des cônes) : <span class="font-mono break-all"
					>{previousCones.doc.calibration_status}</span
				>
			</p>
		{/if}

		{#if infoOpen}
			<div class="mt-2 max-h-[34dvh] overflow-y-auto border-t border-white/10 pt-2">
				{#if summary.shown}
					<!-- Initialisation du run AFFICHÉ, pas du run en préparation. -->
					<p class="mb-1.5 text-[11px] text-white/60 tabular-nums">
						Run Weather AI affiché initialisé le {summary.shown.init ?? 'inconnu'}, distinct du run
						du modèle de fond.
					</p>
				{/if}
				<WeatherAiMentions />
			</div>
		{/if}
	</div>
{/if}
