// apps/web/src/lib/inspector-sync.ts
import type { PipeTooltipData } from '$lib/components/MapTooltip.svelte';
import type {
	ActiveNetworkHighlight,
	CohortOptions,
	CohortSegmentItem,
	CohortSelectionResult,
	GravityTraceResult
} from '$lib/loaders/cohortTrace';
import type { TileTaxonomy } from '$lib/loaders/tileMetadata';

export const INSPECTOR_SYNC_CHANNEL = 'wellies-inspector-sync';

export type SerializedNetworkHighlight =
	| (Omit<CohortSelectionResult, 'matchedSegmentIds'> & { matchedSegmentIds: number[] })
	| (Omit<GravityTraceResult, 'matchedSegmentIds'> & { matchedSegmentIds: number[] });

export interface InspectorSyncSnapshot {
	pipe: PipeTooltipData | null;
	highlight: SerializedNetworkHighlight | null;
	taxonomy: TileTaxonomy | null;
	hasPartitionGraph: boolean;
	isDirectedGraph: boolean;
	isLoadingGraph: boolean;
	graphError: string | null;
	cohortOptions: CohortOptions;
}

export type InspectorSyncMessage =
	| { type: 'state'; payload: InspectorSyncSnapshot }
	| { type: 'request_state' }
	| { type: 'select_cohort' }
	| { type: 'trace_upstream' }
	| { type: 'trace_downstream' }
	| { type: 'change_cohort_options'; options: CohortOptions }
	| { type: 'hover_segment'; segmentId: number | null }
	| { type: 'clear_selection' }
	| { type: 'popout_closed' };

export function createInspectorSyncChannel(): BroadcastChannel | null {
	if (typeof BroadcastChannel === 'undefined') return null;
	return new BroadcastChannel(INSPECTOR_SYNC_CHANNEL);
}

/**
 * Strips Svelte 5 reactive proxies and converts `Set<number>` to `number[]`
 * so `BroadcastChannel.postMessage()` never throws `DataCloneError`.
 */
export function serializeHighlight(
	highlight: ActiveNetworkHighlight | null
): SerializedNetworkHighlight | null {
	if (!highlight) return null;
	if (highlight.mode === 'cohort') {
		const segments: CohortSegmentItem[] = highlight.segments.map((s) => ({
			segmentId: s.segmentId,
			parentSegmentId: s.parentSegmentId,
			hop: s.hop,
			assetId: s.assetId,
			networkHierarchy: s.networkHierarchy,
			materialType: s.materialType,
			materialCategory: s.materialCategory,
			materialRaw: s.materialRaw,
			installYear: s.installYear,
			diameterMm: s.diameterMm,
			lengthM: s.lengthM,
			expectedLife: s.expectedLife,
			remainingLife: s.remainingLife,
			replacementCost: s.replacementCost,
			currentValue: s.currentValue
		}));
		return {
			mode: 'cohort',
			seedSegmentId: highlight.seedSegmentId,
			matchedSegmentIds: Array.from(highlight.matchedSegmentIds),
			segments,
			segmentCount: highlight.segmentCount,
			pipeCount: highlight.pipeCount,
			totalLengthKm: highlight.totalLengthKm,
			materialTypeIds: [...highlight.materialTypeIds],
			materialCategoryIds: [...highlight.materialCategoryIds],
			diameterRangeMm: highlight.diameterRangeMm
				? [highlight.diameterRangeMm[0], highlight.diameterRangeMm[1]]
				: null,
			yearSpan: highlight.yearSpan ? [highlight.yearSpan[0], highlight.yearSpan[1]] : null,
			avgRemainingLife: highlight.avgRemainingLife,
			estReplacementCostNzd: highlight.estReplacementCostNzd,
			replacementCostIsEstimated: highlight.replacementCostIsEstimated,
			hitUnloadedBoundary: highlight.hitUnloadedBoundary,
			elapsedMs: highlight.elapsedMs
		};
	}

	return {
		mode: highlight.mode,
		seedSegmentId: highlight.seedSegmentId,
		matchedSegmentIds: Array.from(highlight.matchedSegmentIds),
		segmentCount: highlight.segmentCount,
		tracedAdditionalCount: highlight.tracedAdditionalCount,
		totalLengthKm: highlight.totalLengthKm,
		directed: highlight.directed,
		provenance: {
			label: highlight.provenance.label,
			tier: highlight.provenance.tier
		},
		elapsedMs: highlight.elapsedMs
	};
}

export function deserializeHighlight(
	highlight: SerializedNetworkHighlight | null
): ActiveNetworkHighlight | null {
	if (!highlight) return null;
	if (highlight.mode === 'cohort') {
		return {
			...highlight,
			matchedSegmentIds: new Set(highlight.matchedSegmentIds)
		};
	}
	return {
		...highlight,
		matchedSegmentIds: new Set(highlight.matchedSegmentIds)
	};
}

export function buildInspectorSnapshot(input: {
	pipe: PipeTooltipData | null;
	highlight: ActiveNetworkHighlight | null;
	taxonomy: TileTaxonomy | null;
	hasPartitionGraph: boolean;
	isDirectedGraph: boolean;
	isLoadingGraph: boolean;
	graphError: string | null;
	cohortOptions: CohortOptions;
}): InspectorSyncSnapshot {
	return {
		pipe: input.pipe ? { ...input.pipe } : null,
		highlight: serializeHighlight(input.highlight),
		taxonomy: input.taxonomy ? (JSON.parse(JSON.stringify(input.taxonomy)) as TileTaxonomy) : null,
		hasPartitionGraph: input.hasPartitionGraph,
		isDirectedGraph: input.isDirectedGraph,
		isLoadingGraph: input.isLoadingGraph,
		graphError: input.graphError,
		cohortOptions: {
			sameMaterial: input.cohortOptions.sameMaterial,
			yearTolerance: input.cohortOptions.yearTolerance,
			diameterTolerance: input.cohortOptions.diameterTolerance ?? 'any',
			includeLaterals: input.cohortOptions.includeLaterals
		}
	};
}
