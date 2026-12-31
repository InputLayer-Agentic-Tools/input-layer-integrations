import { defineCreate } from 'zapier-platform-core';

import { BASE_URL, getInterview, INTERVIEW_SAMPLE, isFinished, sampleOf } from '../api.js';

export default defineCreate({
	key: 'wait_for_interview',
	noun: 'Interview',
	display: {
		label: 'Wait for Interview',
		description:
			'Pauses the Zap until an interview is completed, expires or is canceled, then returns the answers.',
	},
	operation: {
		inputFields: [
			{
				key: 'interview_id',
				label: 'Interview ID',
				type: 'integer',
				required: true,
				helpText:
					'The ID from the step Create Interview. Send the interview link before this step. In a test, it returns made up answers without waiting.',
			},
		],
		perform: async (z, bundle) => {
			const id = bundle.inputData.interview_id;
			const interview = await getInterview(z, bundle, id);
			if (isFinished(interview)) return interview;
			if (bundle.meta?.isLoadingSample) {
				return { ...(await sampleOf(z, interview.model_id)), id: interview.id };
			}

			await z.request({
				method: 'POST',
				url: `${BASE_URL}/interview_requests/${interview.id}/callback`,
				body: { callback_url: z.generateCallbackUrl(), source: 'zapier' },
			});
			return interview;
		},
		performResume: (z, bundle) => getInterview(z, bundle, bundle.inputData.interview_id),
		sample: INTERVIEW_SAMPLE,
	},
});
