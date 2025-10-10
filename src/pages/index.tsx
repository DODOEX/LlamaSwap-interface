import * as React from 'react';
import { AggregatorContainer } from '~/components/Aggregator';
import ConnectButton from '~/components/Aggregator/ConnectButton';
import Layout from '~/layout';
import { getSandwichList } from '~/props/getSandwichList';
import { getTokenList } from '~/props/getTokenList';
import { getTokensMaps } from '~/props/getTokensMaps';

export async function getStaticProps() {
		console.log('[getStaticProps] Start');
		const tokenList = await getTokenList();
		console.log('[getStaticProps] tokenList loaded:', Array.isArray(tokenList) ? tokenList.length : Object.keys(tokenList).length);
		const sandwichList = await getSandwichList();
		console.log('[getStaticProps] sandwichList loaded:', Array.isArray(sandwichList) ? sandwichList.length : Object.keys(sandwichList).length);
		const { tokensSymbolsMap, tokensUrlMap } = getTokensMaps(tokenList);
		console.log('[getStaticProps] tokensMaps loaded:', Object.keys(tokensSymbolsMap).length, Object.keys(tokensUrlMap).length);
		console.log('[getStaticProps] End');
		return {
			props: {
				tokenList,
				sandwichList,
				tokensSymbolsMap,
				tokensUrlMap
			}
		};
}

export default function Aggregator(props) {
	return (
		<Layout title={`Meta-Pool aggregator - DefiLlama`} defaultSEO>
			<ConnectButton {...props} />
			<AggregatorContainer {...props} />
		</Layout>
	);
}
