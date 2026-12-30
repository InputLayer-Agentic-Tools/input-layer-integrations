import type {
	IDataObject,
	IExecuteFunctions,
	IHookFunctions,
	IHttpRequestMethods,
	ILoadOptionsFunctions,
	INodeListSearchResult,
	IWebhookFunctions,
} from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';

type Context = IExecuteFunctions | IHookFunctions | ILoadOptionsFunctions | IWebhookFunctions;

export interface Problem {
	path: string;
	issue: string;
	fix: string;
}

export interface Question {
	label: string;
	type: string;
	question: string;
	options?: string[];
	allowLooping?: boolean;
	allowMultipleItems?: boolean;
}

export interface ModelDetails {
	model_id: number;
	title: string;
	interviews: Array<{ name: string; questions: Question[] }>;
}

interface ModelPage {
	models: Array<{
		model_id: number;
		title: string;
		interviews_count: number;
		available: boolean;
	}>;
	next_page?: number;
}

interface ErrorBody {
	message?: string;
	problems?: Problem[];
}

/** The API lists every problem of a request, each with its fix. n8n would show only the status. */
export function explainError(body: ErrorBody | undefined): {
	message?: string;
	description?: string;
} {
	if (!body) return {};
	if (!body.problems?.length) return { message: body.message };

	return {
		message: body.problems.map(({ path, issue }) => `${path}: ${issue}`).join(' '),
		description: body.problems.map(({ fix }) => fix).join(' '),
	};
}

/** n8n already wraps the error, and wrapping it again would give back the first one, without our message. */
export function toNodeError(context: Context, error: unknown, itemIndex?: number): NodeApiError {
	const {
		message,
		httpCode,
		response,
		context: details,
	} = error as {
		message: string;
		httpCode?: string | null;
		response?: { status?: number; data?: unknown };
		context?: { data?: unknown };
	};
	const body = (response?.data ?? details?.data) as ErrorBody | undefined;
	const explained = explainError(body && typeof body === 'object' ? body : undefined);
	return new NodeApiError(
		context.getNode(),
		{ message },
		{
			message: explained.message ?? message,
			description: explained.description,
			httpCode: httpCode ?? response?.status?.toString(),
			itemIndex,
		},
	);
}

export async function apiRequest<T = IDataObject>(
	context: Context,
	method: IHttpRequestMethods,
	path: string,
	{ body, qs, itemIndex }: { body?: IDataObject; qs?: IDataObject; itemIndex?: number } = {},
): Promise<T> {
	const { baseUrl } = await context.getCredentials<{ baseUrl: string }>('inputLayerApi');
	try {
		return (await context.helpers.httpRequestWithAuthentication.call(context, 'inputLayerApi', {
			method,
			url: `${baseUrl.replace(/\/+$/, '')}/v1${path}`,
			body,
			qs,
			json: true,
		})) as T;
	} catch (error) {
		throw toNodeError(context, error, itemIndex);
	}
}

export async function searchModels(
	this: ILoadOptionsFunctions,
	filter?: string,
	paginationToken?: string,
): Promise<INodeListSearchResult> {
	const page = await apiRequest<ModelPage>(this, 'GET', '/models', {
		qs: { page: paginationToken ?? '1' },
	});
	const { models, next_page: nextPage } = page;
	const wanted = filter?.toLowerCase() ?? '';
	return {
		results: models
			.filter(({ available, title }) => available && title.toLowerCase().includes(wanted))
			.map((model) => ({
				name:
					model.interviews_count > 1
						? `${model.title} (${model.interviews_count} respondents)`
						: model.title,
				value: String(model.model_id),
			})),
		paginationToken: nextPage ? String(nextPage) : undefined,
	};
}
