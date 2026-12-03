<!-- apps/web/src/lib/components/DualRangeSlider.svelte -->
<script lang="ts">
	import { MAX_INSTALL_YEAR, MIN_INSTALL_YEAR } from '$lib/constants';

	let {
		value = $bindable([MIN_INSTALL_YEAR, MAX_INSTALL_YEAR]),
		min = MIN_INSTALL_YEAR,
		max = MAX_INSTALL_YEAR,
		step = 1,
		class: className = ''
	}: {
		value: [number, number];
		min?: number;
		max?: number;
		step?: number;
		class?: string;
	} = $props();

	let range = $derived(max - min || 1);
	let startPct = $derived(Math.max(0, Math.min(100, ((value[0] - min) / range) * 100)));
	let endPct = $derived(Math.max(0, Math.min(100, ((value[1] - min) / range) * 100)));

	function handleStart(e: Event) {
		const val = Number((e.target as HTMLInputElement).value);
		if (val > value[1]) {
			value = [value[1], value[1]];
		} else {
			value = [val, value[1]];
		}
	}

	function handleEnd(e: Event) {
		const val = Number((e.target as HTMLInputElement).value);
		if (val < value[0]) {
			value = [value[0], value[0]];
		} else {
			value = [value[0], val];
		}
	}
</script>

<div class="relative flex w-full touch-none items-center py-2 select-none {className}">
	<!-- Background Track -->
	<div class="relative h-1.5 w-full grow overflow-hidden rounded-full bg-slate-800">
		<!-- Active Range Highlight -->
		<div
			class="absolute top-0 bottom-0 bg-blue-500 transition-all duration-75"
			style="left: {startPct}%; width: {Math.max(0, endPct - startPct)}%;"
		></div>
	</div>

	<!-- Left Slider Thumb Input -->
	<input
		type="range"
		{min}
		{max}
		{step}
		value={value[0]}
		oninput={handleStart}
		class="range-thumb pointer-events-none absolute inset-x-0 w-full appearance-none bg-transparent"
	/>

	<!-- Right Slider Thumb Input -->
	<input
		type="range"
		{min}
		{max}
		{step}
		value={value[1]}
		oninput={handleEnd}
		class="range-thumb pointer-events-none absolute inset-x-0 w-full appearance-none bg-transparent"
	/>
</div>

<style>
	.range-thumb::-webkit-slider-thumb {
		pointer-events: auto;
		appearance: none;
		height: 16px;
		width: 16px;
		border-radius: 9999px;
		border: 2px solid #3b82f6;
		background-color: #ffffff;
		box-shadow: 0 1px 3px rgba(0, 0, 0, 0.4);
		cursor: grab;
		transition:
			transform 0.1s ease,
			box-shadow 0.1s ease;
	}

	.range-thumb::-webkit-slider-thumb:hover {
		transform: scale(1.15);
		box-shadow: 0 0 0 4px rgba(59, 130, 246, 0.25);
	}

	.range-thumb::-webkit-slider-thumb:active {
		cursor: grabbing;
		transform: scale(1.1);
	}

	.range-thumb::-moz-range-thumb {
		pointer-events: auto;
		appearance: none;
		height: 16px;
		width: 16px;
		border-radius: 9999px;
		border: 2px solid #3b82f6;
		background-color: #ffffff;
		box-shadow: 0 1px 3px rgba(0, 0, 0, 0.4);
		cursor: grab;
		transition:
			transform 0.1s ease,
			box-shadow 0.1s ease;
	}

	.range-thumb::-moz-range-thumb:hover {
		transform: scale(1.15);
		box-shadow: 0 0 0 4px rgba(59, 130, 246, 0.25);
	}

	.range-thumb::-moz-range-thumb:active {
		cursor: grabbing;
		transform: scale(1.1);
	}
</style>
