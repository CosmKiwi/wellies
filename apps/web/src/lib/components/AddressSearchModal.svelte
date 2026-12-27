<!-- apps/web/src/lib/components/AddressSearchModal.svelte -->
<script lang="ts">
	import { AddressComplete, type ResolvedAddress } from '@cosmkiwi/nz-address-svelte';
	import { Search, X } from '@lucide/svelte';
	import { tick } from 'svelte';

	let {
		open = $bindable(false),
		onSelect
	}: {
		open: boolean;
		onSelect: (address: ResolvedAddress) => void;
	} = $props();

	let searchQuery = $state('');

	$effect(() => {
		if (!open) return;
		void tick().then(() => {
			const input = document.getElementById('wellies-address-search') as HTMLInputElement | null;
			input?.focus();
			input?.select();
		});
	});

	function handleSelect(address: ResolvedAddress) {
		open = false;
		onSelect(address);
	}
</script>

<!-- Keep mounted (hidden when closed) so AddressComplete retains its in-memory street index & Range cache -->
<div
	class={[
		'fixed inset-0 z-[100] flex items-start justify-center bg-slate-950/80 px-4 pt-20 backdrop-blur-md sm:pt-28',
		!open && 'hidden'
	]}
	onclick={(e) => {
		if (e.target === e.currentTarget) open = false;
	}}
	role="presentation"
>
	<div
		class="w-full max-w-xl rounded-2xl border border-slate-700/80 bg-slate-900/95 p-5 shadow-2xl backdrop-blur-xl"
		style="
			--nz-addr-bg: #0f172a;
			--nz-addr-fg: #f1f5f9;
			--nz-addr-border: #334155;
			--nz-addr-accent: #3b82f6;
			--nz-addr-focus-ring: rgba(59, 130, 246, 0.25);
			--nz-addr-hover-bg: #1e293b;
			--nz-addr-muted: #94a3b8;
			--nz-addr-radius: 12px;
			--nz-addr-font: 'Inter Variable', sans-serif;
		"
	>
		<div class="mb-3 flex items-center justify-between">
			<div class="flex items-center gap-2">
				<Search class="h-4 w-4 text-blue-400" />
				<span class="text-xs font-bold tracking-widest text-slate-300 uppercase">
					Find NZ Address
				</span>
			</div>
			<div class="flex items-center gap-2">
				<kbd
					class="hidden rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-400 sm:inline-block"
				>
					ESC
				</kbd>
				<button
					type="button"
					onclick={() => (open = false)}
					aria-label="Close address search"
					class="cursor-pointer rounded-lg p-1 text-slate-400 transition-colors hover:bg-slate-800 hover:text-white"
				>
					<X class="h-4 w-4" />
				</button>
			</div>
		</div>

		<AddressComplete
			id="wellies-address-search"
			mode="edge"
			bind:value={searchQuery}
			placeholder="Search any NZ address (e.g. 55 Cable St Wellington)..."
			onSelect={handleSelect}
		/>
	</div>
</div>
