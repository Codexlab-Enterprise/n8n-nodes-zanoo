import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class ZanooApi implements ICredentialType {
	name = 'zanooApi';

	displayName = 'Zanoo API';

	icon: Icon = { light: 'file:../icons/zanoo.svg', dark: 'file:../icons/zanoo.dark.svg' };

	documentationUrl = 'https://api.zanoo.in/v1/docs';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			description:
				'In Zanoo open Settings → Developers → API keys and create a key with the "Full access" preset (it starts with zk_live_). The Developer API is included on the Growth plan and above.',
		},
		{
			displayName: 'API Base URL',
			name: 'baseUrl',
			type: 'string',
			default: 'https://api.zanoo.in',
			description: 'Leave as is. Change it only to use a Zanoo test environment.',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: '={{$credentials.baseUrl}}/v1',
			url: '/me',
			method: 'GET',
		},
	};
}
