import { defineAuthentication } from './define.js';
import { BASE_URL } from './api.js';

export default defineAuthentication({
	type: 'custom',
	fields: [
		{
			key: 'api_key',
			label: 'API Key',
			type: 'password',
			required: true,
			helpText:
				'Create an agent only for Zapier in [Input Layer](https://input-layer.com/app/agents) and copy its API key. A new key turns off the previous one of the same agent.',
		},
	],
	test: async (z) => (await z.request({ url: `${BASE_URL}/me` })).data,
	connectionLabel: '{{workspace__name}} ({{agent__name}})',
});
