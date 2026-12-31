import { defineSearch } from 'zapier-platform-core';

import { findInterview, INTERVIEW_SAMPLE } from '../api.js';

export default defineSearch({
	key: 'get_interview',
	noun: 'Interview',
	display: {
		label: 'Get Interview',
		description:
			'Finds an interview by its ID, with its status, and its answers when it is finished.',
	},
	operation: {
		inputFields: [{ key: 'interview_id', label: 'Interview ID', type: 'integer', required: true }],
		perform: async (z, bundle) => {
			const interview = await findInterview(z, bundle, bundle.inputData.interview_id);
			return interview ? [interview] : [];
		},
		sample: INTERVIEW_SAMPLE,
	},
});
