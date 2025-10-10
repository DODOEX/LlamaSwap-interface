import { chunk } from 'lodash';
import { dexToolsChainMap } from '~/components/Aggregator/constants';
import { normalizeTokens } from '~/utils';

const LIQUDITY_THRESHOLD_USD = 1_500_000;
const PERCENT_SANDWICHED_TRADES = 5;

export const getSandwichList = async () => {
	console.time('[getSandwichList] total');
	// Helper to fetch and parse JSON safely with timeout
	const safeFetchJson = async (url, timeoutMs = 10000) => {
		const controller = new AbortController();
		const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
		
		try {
			const res = await fetch(url, { signal: controller.signal });
			clearTimeout(timeoutId);
			
			if (!res.ok) {
				console.error(`Fetch failed: ${url} - Status: ${res.status}`);
				return null;
			}
			const contentType = res.headers.get('content-type');
			if (!contentType || !contentType.includes('application/json')) {
				console.error(`Non-JSON response from: ${url}`);
				return null;
			}
			try {
				return await res.json();
			} catch (err) {
				console.error(`JSON parse error from: ${url}`);
				return null;
			}
		} catch (err) {
			clearTimeout(timeoutId);
			if (err.name === 'AbortError') {
				console.error(`Fetch timeout: ${url}`);
			} else {
				console.error(`Fetch error: ${url}`, err);
			}
			return null;
		}
	};
	try {
			console.time('[getSandwichList] sandwich fetch');
			const sandwichResp = await safeFetchJson(`https://public.api.eigenphi.io/?path=/ethereum/30d/sandwiched_pool&apikey=${process.env.EIGEN_API_KEY}`);
			const sandwichData = sandwichResp?.data || [];
			console.timeEnd('[getSandwichList] sandwich fetch');
			console.log('[getSandwichList] sandwichData:', sandwichData.length);

		console.time('[getSandwichList] top100 fetch');
		const top100Resp = await safeFetchJson(`https://www.dextools.io/shared/analytics/pairs?limit=100&interval=24h&chain=${dexToolsChainMap[1]}`);
		const top100Pairs = top100Resp?.data || [];
		console.timeEnd('[getSandwichList] top100 fetch');
		console.log('[getSandwichList] top100Pairs:', top100Pairs.length);

		const topPairs = top100Pairs
			.filter((pair) => pair.pair.metrics.liquidity > LIQUDITY_THRESHOLD_USD)
			.reduce(
				(acc, pair) => ({
					...acc,
					[normalizeTokens(pair._id.token, pair._id.tokenRef).join('')]: true
				}),
				{}
			);

		console.time('[getSandwichList] pairsData fetch');
			const poolAddresses = chunk(
				sandwichData?.map(({ address }) => address).slice(0, 250), // limit to 250 pools
				30
			);
			const pairsData = (
				await Promise.allSettled(
					poolAddresses.map(
						async (pools) => {
							const resp = await safeFetchJson(`https://api.dexscreener.com/latest/dex/pairs/ethereum/${pools.join(',')}`);
							return resp?.pairs || [];
						}
					)
				)
			)
				.filter(({ status }) => status === 'fulfilled')
				.map(({ value }: any) => value)
				.flat()
				.sort((a, b) => b.liquidity?.usd - a?.liquidity?.usd)
				.slice(0, 250); // limit to 250 pairs
			console.timeEnd('[getSandwichList] pairsData fetch');
			console.log('[getSandwichList] pairsData:', pairsData.length);

		const highLiqPairs = pairsData
			.filter((pair) => pair?.liquidity?.usd > LIQUDITY_THRESHOLD_USD)
			.map((pair) => ({ ...pair, id: normalizeTokens(pair?.baseToken?.address, pair?.quoteToken?.address).join('') }));

		const sandwichList = {
			ethereum: pairsData.reduce((acc, pair) => {
				const pairData = sandwichData.find(({ address }) => address.toLowerCase() === pair?.pairAddress?.toLowerCase());
				const pairId = normalizeTokens(pairData?.tokens[0]?.address, pairData?.tokens[1]?.address).join('');
				if (
					!pairData ||
					(pairData.sandwiched / pairData.trades) * 100 < PERCENT_SANDWICHED_TRADES ||
					topPairs[pairId] ||
					highLiqPairs.find(({ id }) => id === pairId)
				)
					return acc;

				return { ...acc, [pairId]: pairData };
			}, {})
		};

		console.timeEnd('[getSandwichList] total');
		return sandwichList;
	} catch (e) {
		console.log(e);
		console.timeEnd('[getSandwichList] total');
		return [];
	}
};
