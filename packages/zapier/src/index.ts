import zapier, { defineApp } from 'zapier-platform-core';

import { addApiKey, explainError } from './api.js';
import authentication from './authentication.js';
import cancelInterview from './creates/cancel_interview.js';
import createInterview from './creates/create_interview.js';
import waitForInterview from './creates/wait_for_interview.js';
import findInterviews from './searches/find_interviews.js';
import getInterview from './searches/get_interview.js';
import {
	interviewCanceled,
	interviewCompleted,
	interviewExpired,
} from './triggers/interview_finished.js';
import models from './triggers/models.js';
import { version } from './version.js';

export default defineApp({
	version,
	platformVersion: zapier.version,
	authentication,
	beforeRequest: [addApiKey],
	afterResponse: [explainError],
	triggers: {
		[models.key]: models,
		[interviewCompleted.key]: interviewCompleted,
		[interviewExpired.key]: interviewExpired,
		[interviewCanceled.key]: interviewCanceled,
	},
	searches: { [getInterview.key]: getInterview, [findInterviews.key]: findInterviews },
	creates: {
		[createInterview.key]: createInterview,
		[waitForInterview.key]: waitForInterview,
		[cancelInterview.key]: cancelInterview,
	},
});
