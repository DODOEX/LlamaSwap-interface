import { Alert, AlertIcon } from '@chakra-ui/react';

const Phishing = () => {
	return (
		<Alert status="warning" justifyContent={'center'} fontWeight="bold">
			<AlertIcon mr="4px" />
			Please make sure you are on https://metapool.exchange - check the URL carefully.
		</Alert>
	);
};

export { Phishing };
