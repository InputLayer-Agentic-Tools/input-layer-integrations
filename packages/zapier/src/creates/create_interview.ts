import {
	defineCreate,
	type Bundle,
	type PlainInputField,
	type ZObject,
} from 'zapier-platform-core';

import { BASE_URL, getModel, type ModelDetails, type Question } from '../api.js';

/** Zapier waits at most 30 days, and the notice of the expiry arrives after the deadline. */
const MAX_HOURS = 29 * 24;
const VALUE = 'value_';
const FIELD_TYPES: Record<string, PlainInputField['type']> = {
	ST: 'string',
	LT: 'text',
	NUM: 'number',
	PERCENT: 'number',
	CASH: 'number',
	DATE: 'datetime',
	YN: 'boolean',
	MUL: 'string',
};

const nameKey = (index: number) => `respondent_${index + 1}_name`;
const emailKey = (index: number) => `respondent_${index + 1}_email`;

const questionsOf = (model: ModelDetails) =>
	model.interviews.flatMap(({ questions }) => questions).filter(({ type }) => type in FIELD_TYPES);

const isList = (question: Question) =>
	Boolean(question.allowLooping || (question.type === 'MUL' && question.allowMultipleItems));

/** The people and the questions depend on the model. */
export async function modelFields(z: ZObject, bundle: Bundle): Promise<PlainInputField[]> {
	if (!bundle.inputData.model_id) return [];

	const model = await getModel(z, bundle.inputData.model_id);
	const several = model.interviews.length > 1;
	const people = model.interviews.flatMap(({ name }, index): PlainInputField[] => [
		{
			key: nameKey(index),
			label: several ? `${name}: Respondent Name` : 'Respondent Name',
			required: true,
		},
		{
			key: emailKey(index),
			label: several ? `${name}: Respondent Email` : 'Respondent Email',
			helpText:
				'To identify the person. Input Layer sends no email: send the link in the next step.',
		},
	]);
	const values = questionsOf(model).map(
		(question): PlainInputField => ({
			key: `${VALUE}${question.label}`,
			label: `Initial Value: ${question.question.replace(/<[^>]*>/g, '').trim() || question.label}`,
			type: FIELD_TYPES[question.type],
			...(question.options?.length ? { choices: question.options } : {}),
			...(isList(question) ? { list: true } : {}),
			helpText: 'The question opens already filled in. The person can change it.',
		}),
	);
	return [...people, ...values];
}

function initialValues(model: ModelDetails, inputData: Record<string, unknown>) {
	const convert = (question: Question, value: unknown) =>
		question.type === 'DATE' && typeof value === 'string' ? value.slice(0, 10) : value;
	const filled = questionsOf(model).flatMap((question) => {
		const value = inputData[`${VALUE}${question.label}`];
		if (value === undefined || value === null || value === '') return [];
		if (!isList(question)) return [[question.label, convert(question, value)]];

		const list = (Array.isArray(value) ? value : [value]).map((item) => convert(question, item));
		return list.length ? [[question.label, list]] : [];
	});
	return Object.fromEntries(filled) as Record<string, unknown>;
}

function hoursOf(z: ZObject, amount: unknown, unit: unknown): number {
	const hours = Number(amount ?? 7) * (unit === 'hours' ? 1 : 24);
	if (Number.isInteger(hours) && hours >= 1 && hours <= MAX_HOURS) return hours;

	throw new z.errors.Error(
		`Expires After must be from 1 hour to ${MAX_HOURS / 24} days.`,
		'InvalidData',
		400,
	);
}

async function perform(z: ZObject, bundle: Bundle) {
	const { model_id, expires_after, expiry_unit, title, client_reference, ...rest } =
		bundle.inputData;
	const hours = hoursOf(z, expires_after, expiry_unit);
	const model = await getModel(z, model_id);
	const respondents = model.interviews.map((_, index) => ({
		name: rest[nameKey(index)],
		...(rest[emailKey(index)] ? { email: rest[emailKey(index)] } : {}),
	}));
	const values = initialValues(model, rest);
	const { data } = await z.request<Record<string, unknown>>({
		method: 'POST',
		url: `${BASE_URL}/interview_requests`,
		body: {
			model_id: model.model_id,
			expires_in_hours: hours,
			...(respondents.length > 1
				? { interviews: respondents.map((respondent) => ({ respondent })) }
				: { respondent: respondents[0] }),
			...(title ? { title } : {}),
			...(client_reference ? { client_reference: String(client_reference) } : {}),
			...(Object.keys(values).length ? { initial_values: values } : {}),
		},
	});
	return withNumberedLinks(data);
}

/** With several people, each link becomes a field of its own, to be sent in a different step. */
function withNumberedLinks(created: Record<string, unknown>) {
	const { interviews, ...rest } = created;
	if (!Array.isArray(interviews)) return { ...rest, id: created.id as number };

	const people = interviews.map((interview, index) => [`respondent_${index + 1}`, interview]);
	return { ...rest, id: created.id as number, ...Object.fromEntries(people) };
}

export default defineCreate({
	key: 'create_interview',
	noun: 'Interview',
	display: {
		label: 'Create Interview',
		description:
			'Creates an interview for a person and returns its link, to send in the next step.',
	},
	operation: {
		inputFields: [
			{
				key: 'model_id',
				label: 'Interview Model',
				type: 'integer',
				required: true,
				dynamic: 'models.id.title',
				altersDynamicFields: true,
				helpText: 'The models that your team published in Input Layer.',
			},
			modelFields,
			{
				key: 'expires_after',
				label: 'Expires After',
				type: 'integer',
				default: '7',
				required: true,
				helpText: 'Maximum time to answer, up to 29 days. Then the link stops working.',
			},
			{
				key: 'expiry_unit',
				label: 'Expiry Unit',
				choices: { days: 'Days', hours: 'Hours' },
				default: 'days',
				required: true,
			},
			{
				key: 'title',
				label: 'Title',
				helpText: 'Replaces the title of the model in this interview.',
			},
			{
				key: 'client_reference',
				label: 'Client Reference',
				helpText:
					'An identifier of yours, such as an order number. It comes back with the answers. Do not use passwords nor personal data.',
			},
		],
		perform,
		sample: {
			id: 1234,
			model_id: 56,
			interview_url: 'https://form.input-layer.com/?h=example',
			expires_at: '2026-02-07T12:00:00Z',
		},
	},
});
