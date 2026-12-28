<script lang="ts">
	import RouteIcon from '@lucide/svelte/icons/route';
	import WindIcon from '@lucide/svelte/icons/wind';

	import {
		weatherAiStormOptions as options,
		weatherAiStormShown,
		weatherAiStorms
	} from '$lib/stores/weather-ai';

	import LayerToggle from '$lib/components/chrome/layer-toggle.svelte';

	import { palette, phases, stormLabel } from '$lib/weather-ai/storm-render';

	import StormConeLegend from './storm-cone-legend.svelte';

	const shown = $derived($weatherAiStormShown);
</script>

{#if $weatherAiStorms}
	<section class="flex flex-col gap-1.5" aria-label="Dépressions européennes">
		<h3 class="px-1 text-xs font-semibold text-white/90">Dépressions européennes</h3>
		<div class="divide-y divide-white/10 rounded-xl bg-white/[0.04]">
			<LayerToggle
				label="Trajectoires et cônes"
				checked={$options.tracks}
				onCheckedChange={(v) => ($options.tracks = v)}
			>
				{#snippet icon()}<RouteIcon class="size-[18px]" aria-hidden="true" />{/snippet}
			</LayerToggle>
			<LayerToggle
				label="Vent fort à 10 m"
				checked={$options.wind}
				onCheckedChange={(v) => ($options.wind = v)}
			>
				{#snippet icon()}<WindIcon class="size-[18px]" aria-hidden="true" />{/snippet}
			</LayerToggle>
			{#if $options.wind}
				<fieldset class="px-3 py-2">
					<legend class="pt-2 text-xs text-white/80">Seuil du vent instantané en km/h</legend>
					<div class="flex gap-1.5">
						{#each [60, 80, 100] as value (value)}
							<label
								class="relative flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-md border border-white/15 text-sm has-checked:border-sky-300 has-checked:bg-sky-300/15 has-checked:text-sky-200 has-focus-visible:outline-2 has-focus-visible:outline-sky-200"
							>
								<input
									type="radio"
									name="storm-threshold"
									class="sr-only"
									{value}
									bind:group={$options.threshold}
								/>≥ {value}
							</label>
						{/each}
					</div>
					<p class="mt-1 text-[11px] leading-snug text-white/75">
						Grille de 1°. Chaque maille indique le nombre de membres atteignant le seuil. Les
						rafales locales ne sont pas prévues.
					</p>
				</fieldset>
			{/if}
		</div>
		{#if $options.wind || $options.tracks}
			<a
				href={$weatherAiStorms.officialReference.url}
				target="_blank"
				rel="noopener noreferrer"
				class="px-1 text-xs leading-snug text-amber-100 underline underline-offset-2"
				>{$weatherAiStorms.mention}</a
			>
		{/if}
		{#if shown?.tracks}
			{#each shown.pair.storms as storm, n (storm.storm_id)}
				<details class="rounded-xl bg-white/[0.04] px-3 text-xs" open={n === 0}>
					<summary class="cursor-pointer py-3.5 font-semibold"
						>{stormLabel(storm, n)} · {storm.members.filter((m) => m.track[shown.hour / 6]).length} sur
						3 à +{shown.hour} h</summary
					>
					{#each storm.members as m (m.member)}
						{@const point = m.track[shown.hour / 6]}
						<p class="mb-2 leading-snug text-white/85 tabular-nums">
							<i
								class="mr-1 inline-block size-2.5 rounded-full border border-white/60"
								style:background={palette[m.member]}
							></i>M{m.member}
							{#if point}
								· {point.structure_label ? phases[point.structure_label] : 'structure indéterminée'} ·
								{point.mslp_min_hpa.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} hPa
								<br />Vent maximal à 1 000 km ou moins · {point.max_wind10_kmh} km/h
								{#if point.deepening_24h_hpa !== null}<br />Creusement en 24 h · {point.deepening_24h_hpa.toLocaleString(
										'fr-FR',
										{ maximumFractionDigits: 1 }
									)} hPa{/if}
							{:else}· suivi terminé{/if}
						</p>
					{/each}
					<StormConeLegend cone={storm.cone} hour={shown.hour} wind={shown.wind} />
				</details>
			{:else}
				<p class="px-1 text-xs text-white/75">Aucune dépression retenue sur ce cycle.</p>
			{/each}
		{/if}
	</section>
{/if}
