<script lang="ts">
	import { coneAt, strokes } from '$lib/weather-ai/storm-cones';
	import { palette, scale } from '$lib/weather-ai/storm-render';

	import type { StormView } from '$lib/weather-ai/storm-map';

	let { view }: { view: StormView } = $props();
	const sections = $derived(view.pair.storms.flatMap((s) => coneAt(s.cone, view.hour) ?? []));
</script>

<div class="mt-1.5 space-y-1 text-[11px] leading-snug">
	<a
		href={view.pair.officialReference.url}
		target="_blank"
		rel="noopener noreferrer"
		class="block text-amber-100 underline underline-offset-2">{view.pair.mention}</a
	>
	{#if view.wind}
		<p>Vent à 10 m ≥ {view.threshold} km/h · hors rafales</p>
		<div class="flex justify-between">
			<span>Membres</span>
			{#each scale as color, i (color)}
				<span><i style:background={color}></i>{i} sur 3</span>
			{/each}
		</div>
	{/if}
	{#if view.tracks}
		{#if view.pair.storms.length}
			<div class="flex flex-wrap items-center gap-x-3">
				<span>Trajectoires</span>
				{#each palette as color, i (color)}<span
						><i class="rounded-full" style:background={color}></i>M{i}</span
					>{/each}
			</div>
			{#if sections.length}
				<div class="flex items-center gap-2">
					<span>Position du centre</span>
					{#each ['0.68', '0.90'] as level (level)}
						<span class="inline-flex items-center gap-1 rounded bg-white px-1 text-slate-950">
							<b
								class="w-5 border-t-[3px]"
								class:border-dashed={level === '0.90'}
								style:border-color={level === '0.68' ? strokes['0.68'] : strokes['0.90']}
							></b>
							{level.replace('.', ',')}
						</span>
					{/each}
				</div>
				{#if sections.some((e) => e.under_covered['0.68'] || e.under_covered['0.90'])}
					<p class="text-amber-100">Sous-couverture mesurée à cette échéance.</p>
				{/if}
			{:else}<p>Pas de cône à cette échéance.</p>{/if}
		{:else}<p>Aucune dépression retenue sur ce cycle.</p>{/if}
	{/if}
</div>

<style>
	i {
		display: inline-block;
		width: 0.74rem;
		height: 0.74rem;
		border: 1px solid #fff9;
		margin-right: 0.25rem;
		vertical-align: middle;
	}
</style>
