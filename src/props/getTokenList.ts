import { groupBy, mapValues, uniqBy } from 'lodash';
import { IToken } from '~/types';
import { multiCall } from '@defillama/sdk/build/abi';
import { ethers } from 'ethers';
import { nativeTokens } from '~/components/Aggregator/nativeTokens';
import { chainIdToName, dexToolsChainMap, geckoChainsMap } from '~/components/Aggregator/constants';
import { ownTokenList } from '~/constants/tokenlist';
import { protoclIconUrl } from '~/utils';

const tokensToRemove = {
	1: {
		['0xB8c77482e45F1F44dE1745F52C74426C631bDD52'.toLowerCase()]: true
	}
};

const oneInchChains = {
	ethereum: 1,
	bsc: 56,
	polygon: 137,
	optimism: 10,
	arbitrum: 42161,
	avax: 43114,
	gnosis: 100,
	fantom: 250,
	klaytn: 8217
};

const fixTotkens = (tokenlist) => {
	// OKX token logo
	tokenlist[66][0].logoURI = tokenlist[66][1].logoURI;
	// BTC -> BTC.b
	tokenlist[43114].find(
		({ address }) => address.toLowerCase() === '0x152b9d0fdc40c096757f570a51e494bd4b943e50'
	).symbol = 'BTC.b';
	//RSR address
	// tokenlist[1].find(({ address }) => address.toLowerCase() === '0x8762db106b2c2a0bccb3a80d1ed41273552616e8').address =
	// 	'0x320623b8e4ff03373931769a31fc52a4e78b5d70';
		// XDAI -> DAI
		const daiToken = tokenlist[1].find(({ address }) => address.toLowerCase() === '0x6b175474e89094c44da98b954eedeac495271d0f');
		if (daiToken) {
			daiToken.symbol = 'DAI';
		}

		const verseToken = tokenlist[1].find(
			({ address }) => address.toLowerCase() === '0x249cA82617eC3DfB2589c4c17ab7EC9765350a18'.toLowerCase()
		);
		if (verseToken) {
			verseToken.logoURI = protoclIconUrl('verse');
		}

	return tokenlist;
};

export async function getTokenList() {
	console.time('[getTokenList] total');
	
	// Helper for timeout-controlled fetch
	const fetchWithTimeout = async (url, timeoutMs = 10000) => {
		const controller = new AbortController();
		const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
		
		try {
			const res = await fetch(url, { signal: controller.signal });
			clearTimeout(timeoutId);
			return res.json();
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

	// const uniList = await fetch('https://tokens.uniswap.org/').then((r) => r.json());
	// const sushiList = await fetch('https://token-list.sushi.com/').then((r) => r.json());
// ...existing code...
console.time('[getTokenList] oneInch fetch');
const oneInch = await Promise.all(
	Object.values(oneInchChains).map(async (chainId) =>
		fetchWithTimeout(`https://tokens.1inch.io/v1.1/${chainId}`)
	)
);
console.timeEnd('[getTokenList] oneInch fetch');
console.log('[getTokenList] oneInch length:', oneInch.length);

console.time('[getTokenList] sushi/gecko/logos/own fetch');
const [sushiList, geckoList, logos, ownList] = await Promise.all([
	fetchWithTimeout('https://token-list.sushi.com/'),
	fetchWithTimeout('https://defillama-datasets.llama.fi/tokenlist/all.json'),
	fetchWithTimeout('https://defillama-datasets.llama.fi/tokenlist/logos.json'),
	fetchWithTimeout('https://raw.githubusercontent.com/0xngmi/tokenlists/master/canto.json')
]);
console.timeEnd('[getTokenList] sushi/gecko/logos/own fetch');
console.log('[getTokenList] sushiList.tokens:', sushiList?.tokens?.length);
console.log('[getTokenList] geckoList:', geckoList?.length);
console.log('[getTokenList] logos:', Object.keys(logos || {}).length);
console.log('[getTokenList] ownList:', ownList?.length);

console.time('[getTokenList] token processing');
	const oneInchList = Object.values(oneInchChains)
		.map((chainId, i) =>
			oneInch[i] ? Object.values(oneInch[i]).map((token: { address: string }) => ({
				...token,
				chainId
			})) : []
		)
		.flat();

	const allTokens = [...nativeTokens, ...ownTokenList, ...(sushiList?.tokens || []), ...oneInchList, ...(ownList || [])];
	const malformedTokens = allTokens.filter(token => typeof token.address !== 'string' || !token.address);
	const validTokens = allTokens.filter(token => typeof token.address === 'string' && token.address);
	if (malformedTokens.length > 0) {
		console.warn(`Malformed tokens skipped: ${malformedTokens.length}`);
	}
	console.time('[getTokenList] tokensByChain grouping');
	const tokensByChain = mapValues(
		groupBy(validTokens, 'chainId'),
		(val) => uniqBy(val, (token: IToken) => token.address.toLowerCase()).slice(0, 250) // limit to 250 tokens per chain
	);
	console.timeEnd('[getTokenList] tokensByChain grouping');
	console.log('[getTokenList] tokensByChain chains:', Object.keys(tokensByChain).length);

	console.time('[getTokenList] tokensFiltered mapping');
	let tokensFiltered = mapValues(tokensByChain, (val, key) => {
		return val
			.filter((token) => !tokensToRemove[key]?.[token.address.toLowerCase()])
			.map((token) => ({ ...token, address: token.address.toLowerCase() }));
	});
	console.timeEnd('[getTokenList] tokensFiltered mapping');

	console.time('[getTokenList] fixTotkens');
	tokensFiltered = fixTotkens(tokensFiltered);
	console.timeEnd('[getTokenList] fixTotkens');

	console.time('[getTokenList] getTopTokensByChain');
	// get top tokens on each chain
	const topTokensByChain = await Promise.allSettled(
		Object.keys(tokensFiltered).map((chain) => getTopTokensByChain(chain))
	);
	console.timeEnd('[getTokenList] getTopTokensByChain');

	console.time('[getTokenList] topTokensByVolume processing');
	const topTokensByVolume = Object.fromEntries(
		topTokensByChain
			.map((chain) => (chain.status === 'fulfilled' ? chain.value : null))
			.filter((chain) => chain !== null && chain[1].length > 0 && tokensFiltered[chain[0]])
	);
	console.timeEnd('[getTokenList] topTokensByVolume processing');

	// store unique tokens by chain
	const uniqueTokenList = {};

	for (const chain in tokensFiltered) {
		tokensFiltered[chain].forEach((token) => {
			if (!uniqueTokenList[chain]) {
				uniqueTokenList[chain] = new Set();
			}

			uniqueTokenList[chain].add(token.address);
		});
	}

	// store coingecko tokens that aren't in above token list by chain
	const geckoListByChain = {};

	if (geckoList && geckoList.length > 0) {
		geckoList.forEach((geckoToken) => {
			Object.entries(geckoToken.platforms || {}).forEach(([chain, address]: [string, string]) => {
				const id = geckoChainsMap[chain];

				if (id && !uniqueTokenList[String(id)]?.has(address.toLowerCase())) {
					if (!geckoListByChain[id]) {
						geckoListByChain[id] = new Set();
					}

					geckoListByChain[id].add(address.toLowerCase());
				}
			});
		});
	}

	// fetch name, symbol, decimals fo coingecko tokens
	const geckoTokensList = await Promise.allSettled(
		Object.entries(geckoListByChain)
			.filter(([chain]) => chain !== '43114')
			.map(([chain, tokens]: [string, Set<string>]) => getTokensData([chain, Array.from(tokens || new Set())]))
	);

	const formatAndSortTokens = (tokens, chain) => {
		return tokens
			.map((t) => {
				const geckoId =
					geckoList && geckoList.length > 0
						? geckoList.find((geckoCoin) => geckoCoin.symbol === t.symbol?.toLowerCase())?.id ?? null
						: null;

				const volume24h =
					topTokensByVolume[chain]?.find((item => item['_id']?.token === t.address))?.['volume24h'] ?? 0;

				return {
					...t,
					label: t.symbol,
					value: t.address,
					geckoId,
					logoURI: t.ownLogoURI || `https://icons.llamao.fi/icons/tokens/${t.chainId}/${t.address}?h=20&w=20`,
					logoURI2: t.logoURI || logos[geckoId] || null,
					volume24h
				};
			})
			.sort((a, b) => (b.address === ethers.constants.AddressZero ? 1 : b.volume24h - a.volume24h));
	};

	// store coingecko token lists by chain
	const cgList = {};
	geckoTokensList.forEach((data) => {
		if (data.status === 'rejected') return;

		const [chain, tokens] = data.value;

		if (!cgList[chain]) {
			cgList[chain] = [];
		}

		cgList[chain] = formatAndSortTokens(tokens || [], chain);
	});

	// format and store final tokens list
	let tokenlist = {};
	for (const chain in tokensFiltered) {
		tokenlist[chain] = [...formatAndSortTokens(tokensFiltered[chain] || [], chain), ...(cgList[chain] || [])];
	}

		console.timeEnd('[getTokenList] total');
		return tokenlist;
}

// use multicall to fetch tokens name, symbol and decimals
const getTokensData = async ([chainId, tokens]: [string, Array<string>]): Promise<[string, Array<IToken>]> => {
	const chainName = chainIdToName(chainId);

	if (process.env.NODE_ENV === 'development') {
		return [chainId, []];
	}

	if (!chainName) {
		return [chainId, []];
	}

	const { output: names } = await multiCall({
		abi: {
			constant: true,
			inputs: [],
			name: 'name',
			outputs: [
				{
					name: '',
					type: 'string'
				}
			],
			payable: false,
			stateMutability: 'view',
			type: 'function'
		},
		chain: chainName,
		calls: tokens.map((token) => ({ target: token }))
	});

	const { output: symbols } = await multiCall({
		abi: 'erc20:symbol',
		chain: chainName,
		calls: tokens.map((token) => ({ target: token }))
	});

	const { output: decimals } = await multiCall({
		abi: 'erc20:decimals',
		chain: chainName,
		calls: tokens.map((token) => ({ target: token }))
	});

	const data = [];

	tokens.forEach((token, i) => {
		const name = names[i];
		const symbol = symbols[i];
		const decimal = decimals[i];

		if (name.success && symbol.success && decimal.success) {
			data.push({
				name: name.output,
				symbol: symbol.output,
				decimals: decimal.output,
				address: token,
				chainId,
				geckoId: null,
				logoURI: null,
				isGeckoToken: true
			});
		}
	});

	return [chainId, data];
};

const getTopTokensByChain = async (chainId) => {
	try {
		if (!dexToolsChainMap[chainId]) {
			console.log(`[getTopTokensByChain] ${chainId} not supported by dex tools.`);
			return [chainId, []];
		}

		console.time(`[getTopTokensByChain] ${chainId}`);
		
		const controller = new AbortController();
		const timeoutId = setTimeout(() => controller.abort(), 10000); // 10 second timeout
		
		const res = await fetch(
			`https://www.dextools.io/shared/analytics/pairs?limit=200&interval=24h&chain=${dexToolsChainMap[chainId]}`,
			{ signal: controller.signal }
		);
		
		clearTimeout(timeoutId);
		const data = await res.json();
		console.timeEnd(`[getTopTokensByChain] ${chainId}`);
		console.log(`[getTopTokensByChain] ${chainId} returned:`, data?.data?.length || 0);

		return [chainId, data?.data || []];
	} catch (error) {
		if (error.name === 'AbortError') {
			console.error(`[getTopTokensByChain] ${chainId} timeout`);
		} else {
			console.error(`[getTopTokensByChain] ${chainId} error:`, error.message);
		}
		return [chainId, []];
	}
};
