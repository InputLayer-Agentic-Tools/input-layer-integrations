import type { FieldType, IDataObject, ResourceMapperField } from 'n8n-workflow';

import type { ModelDetails, Question } from './GenericFunctions';

const FIELD_TYPES: Record<string, FieldType> = {
	ST: 'string',
	LT: 'string',
	NUM: 'number',
	PERCENT: 'number',
	CASH: 'number',
	DATE: 'dateTime',
	YN: 'boolean',
	MUL: 'options',
};

function questionsOf(model: ModelDetails): Question[] {
	return model.interviews.flatMap(({ questions }) => questions);
}

/** Files cannot be filled in beforehand, so they are not in the list. */
export function initialValueFields(model: ModelDetails): ResourceMapperField[] {
	return questionsOf(model)
		.filter(({ type }) => type in FIELD_TYPES)
		.map(({ label, type, question, options }) => ({
			id: label,
			displayName: question.replace(/<[^>]*>/g, '').trim() || label,
			required: false,
			defaultMatch: false,
			display: true,
			type: FIELD_TYPES[type],
			options: options?.map((option) => ({ name: option, value: option })),
		}));
}

/** From what n8n has in the fields to what the API accepts: a date without time, and a list when it is asked for. */
export function initialValuesFor(model: ModelDetails, values: IDataObject): IDataObject {
	const questions = new Map(questionsOf(model).map((question) => [question.label, question]));
	const filled = Object.entries(values).filter(
		([, value]) => value !== null && value !== undefined && value !== '',
	);
	return Object.fromEntries(
		filled.map(([label, value]) => {
			const question = questions.get(label);
			const converted =
				question?.type === 'DATE' && typeof value === 'string' ? value.slice(0, 10) : value;
			return [label, question?.allowLooping && !Array.isArray(converted) ? [converted] : converted];
		}),
	);
}
