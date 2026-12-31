import { defineTrigger } from 'zapier-platform-core';

import { BASE_URL } from '../api.js';

interface ModelPage {
	models: Array<{ model_id: number; title: string; available: boolean }>;
}

/** Only fills in the list of models in the other steps. */
export default defineTrigger({
	key: 'models',
	noun: 'Model',
	display: {
		label: 'List Interview Models',
		description: 'Triggers when a list of the published models is needed.',
		hidden: true,
	},
	operation: {
		type: 'polling',
		canPaginate: true,
		perform: async (z, bundle) => {
			const page = (bundle.meta?.page ?? 0) + 1;
			const { data } = await z.request<ModelPage>({ url: `${BASE_URL}/models`, params: { page } });
			return data.models
				.filter(({ available }) => available)
				.map(({ model_id, title }) => ({ id: String(model_id), title }));
		},
	},
});
