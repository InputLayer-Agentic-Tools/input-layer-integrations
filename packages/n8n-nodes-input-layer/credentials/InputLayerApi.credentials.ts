import type {
	IAuthenticateGeneric,
	ICredentialTestRequest,
	ICredentialType,
	Icon,
	INodeProperties,
} from 'n8n-workflow';

export class InputLayerApi implements ICredentialType {
	name = 'inputLayerApi';

	displayName = 'Input Layer API';

	icon: Icon = {
		light: 'file:../icons/input-layer.svg',
		dark: 'file:../icons/input-layer.dark.svg',
	};

	documentationUrl =
		'https://github.com/InputLayer-Agentic-Tools/input-layer-integrations/tree/main/packages/n8n-nodes-input-layer#credentials';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			placeholder: 'idx_...',
			description:
				'Key of an agent, created at input-layer.com/app/agents. Use an agent only for n8n: a new key turns off the previous one of the same agent.',
		},
		{
			displayName: 'Base URL',
			name: 'baseUrl',
			type: 'string',
			default: 'https://api.input-layer.com',
			description: 'Change it only when the Input Layer team asks you to',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: { headers: { Authorization: '=Bearer {{$credentials.apiKey}}' } },
	};

	test: ICredentialTestRequest = {
		request: { baseURL: '={{$credentials.baseUrl}}', url: '/v1/me' },
	};
}
