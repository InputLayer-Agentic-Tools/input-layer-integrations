import type { INodeProperties } from 'n8n-workflow';

/** n8n accepts the signed resume address, which is different for each step, only from an operation with this value. */
export const WAIT_OPERATION = 'sendAndWait';

const forOperation = (...operation: string[]) => ({ show: { operation } });
const forCreateFrom = (source: string) => ({ show: { operation: ['create'], source: [source] } });

const QUESTIONS_EXAMPLE = JSON.stringify(
	[
		{ type: 'ST', label: 'company', question: 'What is the name of the company?', required: true },
		{ type: 'MUL', label: 'size', question: 'How many employees?', options: ['1-10', '11+'] },
	],
	null,
	2,
);

/** An AI agent that fills in the field reads this text too, so it has the whole format. */
const QUESTIONS_HELP = [
	'JSON list of questions, in order. Each one has type, label (unique, in snake_case) and question (the text that the person reads), and optionally description and required.',
	'Types: ST short text, LT long text, NUM number, PERCENT percentage, CASH amount of money, DATE date, YN yes or no, MUL multiple choice, FILE file, MSG text without an answer.',
	'MUL needs options, a list of 2 or more texts, and accepts allowMultipleItems.',
	'NUM, PERCENT, CASH and DATE accept limInf and limSup.',
	'show_if, such as {"label": "certified", "value": true}, shows a question only after that answer to an earlier YN or MUL question.',
	'To group the questions by subject, send a list of blocks instead, each with name and questions.',
].join(' ');

export const modelLocator: INodeProperties = {
	displayName: 'Interview Model',
	name: 'model',
	type: 'resourceLocator',
	default: { mode: 'list', value: '' },
	required: true,
	description: 'Only the models that your team published in Input Layer are in the list',
	modes: [
		{
			displayName: 'From List',
			name: 'list',
			type: 'list',
			typeOptions: { searchListMethod: 'searchModels', searchable: true },
		},
		{
			displayName: 'By ID',
			name: 'id',
			type: 'string',
			placeholder: 'e.g. 1234',
			validation: [
				{ type: 'regex', properties: { regex: '^\\d+$', errorMessage: 'The ID is a number' } },
			],
		},
	],
};

export const properties: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		options: [
			{
				name: 'Cancel Interview',
				value: 'cancel',
				action: 'Cancel an interview',
				description:
					'Close the links of an interview that is no longer needed. It cannot be undone.',
			},
			{
				name: 'Create Interview',
				value: 'create',
				action: 'Create an interview',
				description: 'Create an interview for a person and get its link, to send in the next step',
			},
			{
				name: 'Find Interviews',
				value: 'find',
				action: 'Find interviews',
				description: 'List the interviews created with the same API key, without the answers',
			},
			{
				name: 'Get Interview',
				value: 'get',
				action: 'Get an interview',
				description: 'Get the status of an interview, and its answers when it is finished',
			},
			{
				name: 'Wait for Interview',
				value: WAIT_OPERATION,
				action: 'Wait for an interview',
				description:
					'Pause the workflow until the interview is completed, expires or is canceled, then get the answers',
			},
		],
		default: 'create',
	},
	{
		displayName: 'Questions From',
		name: 'source',
		type: 'options',
		noDataExpression: true,
		options: [
			{
				name: 'Published Model',
				value: 'model',
				description: 'Send an interview that your team published in Input Layer',
			},
			{
				name: 'This Step',
				value: 'questions',
				description: 'Send questions written here, by a previous step or by an AI agent',
			},
		],
		default: 'model',
		displayOptions: forOperation('create'),
	},
	{ ...modelLocator, displayOptions: forCreateFrom('model') },
	{
		displayName: 'Title',
		name: 'title',
		type: 'string',
		default: '',
		required: true,
		placeholder: 'e.g. Supplier registration',
		displayOptions: forCreateFrom('questions'),
		description: 'Short title of the interview, in its language. The person may see it.',
	},
	{
		displayName: 'Questions',
		name: 'questions',
		type: 'json',
		typeOptions: { rows: 10 },
		default: QUESTIONS_EXAMPLE,
		required: true,
		displayOptions: forCreateFrom('questions'),
		description: QUESTIONS_HELP,
	},
	{
		displayName: 'Language',
		name: 'language',
		type: 'options',
		options: [
			{ name: 'English', value: 'en' },
			{ name: 'Portuguese (Brazil)', value: 'pt-BR' },
		],
		default: 'en',
		displayOptions: forCreateFrom('questions'),
		description:
			'Language of the buttons, messages and dates. Write the questions in the same one.',
	},
	{
		displayName: 'Respondents',
		name: 'respondents',
		type: 'fixedCollection',
		placeholder: 'Add Respondent',
		typeOptions: { multipleValues: true, sortable: true },
		default: { respondent: [{ name: '', email: '' }] },
		required: true,
		displayOptions: forOperation('create'),
		description:
			'Who answers. Add more than one only when a published model has a part for each person, in the order of the model. To send the same questions to several people, use one item for each.',
		options: [
			{
				displayName: 'Respondent',
				name: 'respondent',
				values: [
					{
						displayName: 'Name',
						name: 'name',
						type: 'string',
						default: '',
						placeholder: 'e.g. Nathan Smith',
					},
					{
						displayName: 'Email',
						name: 'email',
						type: 'string',
						default: '',
						placeholder: 'e.g. nathan@example.com',
						description:
							'To identify the person. Input Layer sends no email: send the link in the next step.',
					},
				],
			},
		],
	},
	{
		displayName: 'Expires After',
		name: 'expiresAfter',
		type: 'number',
		typeOptions: { minValue: 1, numberPrecision: 0 },
		default: 7,
		required: true,
		displayOptions: forOperation('create'),
		description: 'Maximum time to answer, up to 30 days. Then the link stops working.',
	},
	{
		displayName: 'Expiry Unit',
		name: 'expiryUnit',
		type: 'options',
		options: [
			{ name: 'Days', value: 'days' },
			{ name: 'Hours', value: 'hours' },
		],
		default: 'days',
		displayOptions: forOperation('create'),
	},
	{
		displayName: 'Initial Values',
		name: 'initialValues',
		type: 'resourceMapper',
		noDataExpression: true,
		default: { mappingMode: 'defineBelow', value: null },
		displayOptions: forCreateFrom('model'),
		description: 'Questions that open already filled in. The person can change them.',
		typeOptions: {
			loadOptionsDependsOn: ['model.value'],
			resourceMapper: {
				resourceMapperMethod: 'getInitialValueFields',
				mode: 'add',
				valuesLabel: 'Initial Values',
				fieldWords: { singular: 'question', plural: 'questions' },
				addAllFields: false,
				supportAutoMap: false,
			},
		},
	},
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: forOperation('create'),
		options: [
			{
				displayName: 'Client Reference',
				name: 'client_reference',
				type: 'string',
				default: '',
				description:
					'An identifier of yours, such as an order number. It comes back with the answers. Do not use passwords nor personal data.',
			},
			{
				displayName: 'Title',
				name: 'title',
				type: 'string',
				default: '',
				displayOptions: { show: { '/source': ['model'] } },
				description: 'Replaces the title of the model in this interview',
			},
		],
	},
	{
		displayName: 'Interview ID',
		name: 'interviewId',
		type: 'string',
		default: '',
		required: true,
		placeholder: 'e.g. 1234',
		displayOptions: forOperation('cancel', 'get', WAIT_OPERATION),
		description: 'The ID that Create Interview returned',
	},
	{
		displayName: 'Return All',
		name: 'returnAll',
		type: 'boolean',
		default: false,
		displayOptions: forOperation('find'),
		description: 'Whether to return all results or only up to a given limit',
	},
	{
		displayName: 'Limit',
		name: 'limit',
		type: 'number',
		typeOptions: { minValue: 1 },
		default: 50,
		displayOptions: { show: { operation: ['find'], returnAll: [false] } },
		description: 'Max number of results to return',
	},
	{
		displayName: 'Status',
		name: 'status',
		type: 'options',
		options: [
			{ name: 'Any', value: '' },
			{ name: 'Canceled', value: 'canceled' },
			{ name: 'Completed', value: 'completed' },
			{ name: 'Expired', value: 'expired' },
		],
		default: '',
		displayOptions: forOperation('find'),
		description: 'Only the interviews that finished this way',
	},
	{
		...modelLocator,
		name: 'modelFilter',
		required: false,
		displayOptions: forOperation('find'),
		description: 'Only the interviews of this model. Leave it empty to find all of them.',
	},
	{
		displayName:
			'Send the interview link before this step, such as with Gmail or Slack. It waits for one interview at a time: for many, use the trigger in another workflow.',
		name: 'waitNotice',
		type: 'notice',
		default: '',
		displayOptions: forOperation(WAIT_OPERATION),
	},
];
