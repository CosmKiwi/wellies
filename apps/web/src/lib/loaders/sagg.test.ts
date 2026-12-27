import { describe, expect, test } from 'bun:test';
import { SpatialAggregateCube } from './sagg';

interface SyntheticSaggRow {
	network_id: number;
	system_type: number;
	network_hierarchy: number;
	material_category: number;
	install_year: number;
	asset_count: number;
	asset_length_m: number;
	expected_life: number; // sum of expected life across asset_count
	earliest_install_date: number; // YYYYMMDD
	latest_install_date: number; // YYYYMMDD
}

function buildSaggBuffer(rows: SyntheticSaggRow[]): ArrayBuffer {
	const stride = 26;
	const buf = new ArrayBuffer(16 + rows.length * stride);
	const view = new DataView(buf);
	const bytes = new Uint8Array(buf);

	// 16-byte SAGG header
	bytes.set([0x53, 0x41, 0x47, 0x47], 0); // "SAGG"
	view.setUint16(4, 1, true); // version
	view.setUint16(6, stride, true);
	view.setUint32(8, rows.length, true);

	for (let i = 0; i < rows.length; i++) {
		const r = rows[i];
		const base = 16 + i * stride;
		view.setUint8(base + 0, r.network_id);
		view.setUint8(base + 1, r.system_type);
		view.setUint8(base + 2, r.network_hierarchy);
		view.setUint8(base + 3, r.material_category);
		view.setUint16(base + 4, r.install_year, true);
		view.setUint32(base + 6, r.asset_count, true);
		view.setUint32(base + 10, r.asset_length_m, true);
		view.setUint32(base + 14, r.expected_life, true);
		view.setUint32(base + 18, r.earliest_install_date, true);
		view.setUint32(base + 22, r.latest_install_date, true);
	}

	return buf;
}

const currentYear = new Date().getFullYear();

const sampleRows: SyntheticSaggRow[] = [
	// Wellington (net 3), Potable (sys 1), Main (hier 2), Concrete (mat 2), installed 20 yrs ago, 50 yr life -> +30 yrs remaining
	{
		network_id: 3,
		system_type: 1,
		network_hierarchy: 2,
		material_category: 2,
		install_year: currentYear - 20,
		asset_count: 100,
		asset_length_m: 10_000, // 10 km
		expected_life: 5_000, // 50 yrs * 100
		earliest_install_date: (currentYear - 20) * 10000 + 101,
		latest_install_date: (currentYear - 20) * 10000 + 1231
	},
	// Wellington (net 3), Wastewater (sys 3), Trunk (hier 1), Metal (mat 3), installed 80 yrs ago, 60 yr life -> -20 yrs remaining (past life!)
	{
		network_id: 3,
		system_type: 3,
		network_hierarchy: 1,
		material_category: 3,
		install_year: currentYear - 80,
		asset_count: 100,
		asset_length_m: 20_000, // 20 km
		expected_life: 6_000, // 60 yrs * 100
		earliest_install_date: (currentYear - 80) * 10000 + 315,
		latest_install_date: (currentYear - 80) * 10000 + 620
	},
	// Napier (net 11), Stormwater (sys 2), Main (hier 2), Unknown material (mat 6), unknown install year (0), no expected_life
	{
		network_id: 11,
		system_type: 2,
		network_hierarchy: 2,
		material_category: 6,
		install_year: 0,
		asset_count: 200,
		asset_length_m: 30_000, // 30 km
		expected_life: 0,
		earliest_install_date: 0,
		latest_install_date: 0
	},
	// Auckland (net 1), Potable (sys 1), Service (hier 3), Plastic (mat 5), installed 5 yrs ago, bogus future date 20991231
	{
		network_id: 1,
		system_type: 1,
		network_hierarchy: 3,
		material_category: 5,
		install_year: currentYear - 5,
		asset_count: 100,
		asset_length_m: 40_000, // 40 km
		expected_life: 0, // no expected_life
		earliest_install_date: (currentYear - 5) * 10000 + 401,
		latest_install_date: 20991231 // should be ignored by future-date guard
	}
];

describe('SpatialAggregateCube (.sagg)', () => {
	test('rejects invalid SAGG header', () => {
		const bad = new ArrayBuffer(16);
		new Uint8Array(bad).set([0x4e, 0x4f, 0x50, 0x45], 0);
		expect(() => new SpatialAggregateCube(bad)).toThrow(/Invalid SAGG header/);
	});

	test('query() computes totals, coverage percentages, remaining life, and past-life % honestly', () => {
		const cube = new SpatialAggregateCube(buildSaggBuffer(sampleRows));
		const res = cube.query({ includeUnknown: true });

		// Total: 500 assets, 100.0 km
		expect(res.assetCount).toBe(500);
		expect(res.totalLengthKm).toBe(100);

		// Dated: 300 / 500 = 60.0% (Napier's 200 have install_year === 0)
		expect(res.datedAssetCount).toBe(300);
		expect(res.datedCoveragePct).toBe(60);

		// Known material: 300 / 500 = 60.0% (Napier's 200 have material_category === 6)
		expect(res.knownMaterialAssetCount).toBe(300);
		expect(res.knownMaterialCoveragePct).toBe(60);

		// Expected life coverage: 200 / 500 = 40.0% (only Wellington rows)
		// Remaining life: (100 * 30 + 100 * -20) / 200 = +5.0 yrs
		// Past life: 100 / 200 = 50.0%
		expect(res.expectedLifeAssetCount).toBe(200);
		expect(res.expectedLifeCoveragePct).toBe(40);
		expect(res.avgRemainingLife).toBe(5);
		expect(res.pastLifeAssetCount).toBe(100);
		expect(res.pastLifePct).toBe(50);
	});

	test('query() keeps histogram decoupled from yearRange while filtering KPIs', () => {
		const cube = new SpatialAggregateCube(buildSaggBuffer(sampleRows));
		const res = cube.query(
			{
				yearRange: [currentYear - 10, currentYear],
				includeUnknown: false
			},
			1870,
			currentYear
		);

		// Only Auckland's 100 assets fall in [currentYear - 10, currentYear]
		expect(res.assetCount).toBe(100);
		expect(res.totalLengthKm).toBe(40);
		expect(res.avgRemainingLife).toBeNull();
		expect(res.pastLifePct).toBeNull();

		// Full histogram still contains Wellington's older cohorts
		expect(res.histogram[currentYear - 20 - 1870]).toBe(100);
		expect(res.histogram[currentYear - 80 - 1870]).toBe(100);
		expect(res.histogram[currentYear - 5 - 1870]).toBe(100);
	});

	test('groupBy() supports 1D and 2D pivots, install_decade, and multi-select filters', () => {
		const cube = new SpatialAggregateCube(buildSaggBuffer(sampleRows));

		// 2D pivot: network_id x system_type
		const byNetwork = cube.groupBy({
			groupBy: 'network_id',
			splitBy: 'system_type',
			includeUnknown: true
		});

		const wellington = byNetwork.find((r) => r.key === 3);
		expect(wellington).toBeDefined();
		expect(wellington?.assetCount).toBe(200);
		expect(wellington?.lengthKm).toBe(30);
		expect(wellington?.sharePct).toBe(30);
		expect(wellington?.datedPct).toBe(100);
		expect(wellington?.expectedLifeCoveragePct).toBe(100);
		expect(wellington?.avgRemainingLife).toBe(5);
		expect(wellington?.pastLifePct).toBe(50);
		expect(wellington?.splits?.length).toBe(2);

		const napier = byNetwork.find((r) => r.key === 11);
		expect(napier?.datedPct).toBe(0);
		expect(napier?.knownMaterialPct).toBe(0);
		expect(napier?.avgRemainingLife).toBeNull();
		expect(napier?.pastLifePct).toBeNull();

		// 1D pivot: install_decade with multi-select network filter
		const byDecade = cube.groupBy({
			groupBy: 'install_decade',
			networkIds: new Set([3, 11]),
			includeUnknown: true
		});

		const unknownDecade = byDecade.find((r) => r.key === 0);
		expect(unknownDecade?.assetCount).toBe(200);
		expect(byDecade.length).toBe(3); // 2 Wellington decades + Unknown (0)
	});

	test('getNetworkSystemFreshness() guards against bogus future dates and falls back to install_year', () => {
		const cube = new SpatialAggregateCube(buildSaggBuffer(sampleRows));
		const freshness = cube.getNetworkSystemFreshness();

		const aklPotable = freshness.find((r) => r.networkId === 1 && r.systemType === 1);
		expect(aklPotable).toBeDefined();
		expect(aklPotable?.latestInstallDate).toBeNull(); // 20991231 rejected
		expect(aklPotable?.latestInstallYear).toBe(currentYear - 5);

		const wgtnPotable = freshness.find((r) => r.networkId === 3 && r.systemType === 1);
		expect(wgtnPotable?.latestInstallDate).toBe((currentYear - 20) * 10000 + 1231);
	});
});
