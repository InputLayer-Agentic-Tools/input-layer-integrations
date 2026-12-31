# @input-layer/n8n-nodes-input-layer

[n8n](https://n8n.io) community nodes for [Input Layer](https://input-layer.com): send an interview to a person, wait for the answers and use them in your workflow.

> In development. The package is not on npm yet.

## Installation

Follow the [installation guide](https://docs.n8n.io/integrations/community-nodes/installation/) of the n8n community nodes.

## Credentials

1. In [Input Layer](https://input-layer.com/app/agents), create an agent only for n8n and copy its API key. Creating another key for the same agent turns off the previous one.
2. In n8n, create an **Input Layer API** credential and paste the key.

## Before you start

**Create Interview** sends a model of your team or questions written in the step. **Interview Model** lists the models with the tag `published` in Input Layer.

n8n needs a public `https` address for **Wait for Interview** and for the trigger. Without one, such as in a local n8n, use **Get Interview** to check the interview.

## Operations

| Operation              | What it does                                                                                                                                                                        |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Create Interview**   | Creates the interview from a model or from your questions and returns `interview_url`, the link for the person. With more than one respondent, each one has a link in `interviews`. |
| **Wait for Interview** | Pauses the workflow until the interview is completed, expires or is canceled, then returns the answers.                                                                             |
| **Get Interview**      | Returns the status, and the answers when the interview is finished.                                                                                                                 |
| **Cancel Interview**   | Closes the links of an interview that is no longer needed. It cannot be undone, and the interviews of who did not finish go back to the plan.                                       |
| **Find Interviews**    | Lists the interviews created with the same API key, by status or model, without the answers.                                                                                        |

**Input Layer Trigger** starts a workflow when an interview is completed, expires or is canceled. It receives every interview created with the same API key.

Input Layer sends no email. Send the link with the node that you prefer, such as Gmail, Slack or WhatsApp.

## Usage

### Ask a person and wait

1. **Create Interview**: choose the model, the respondent and the deadline.
2. **Gmail** or **Slack**: send `{{ $json.interview_url }}`.
3. **Wait for Interview**: in **Interview ID**, use `{{ $('Create an interview').item.json.id }}`.
4. Use the answers by the label of the question: `{{ $json.answers_by_label.city.answer }}`.

An expired or canceled interview also continues the workflow. Check `{{ $json.status }}`, which is `completed`, `expired` or `canceled`.

### Let an AI agent write the questions

In **Create Interview**, set **Questions From** to **This Step**. **Questions** is a JSON list, and its help text describes the format:

```json
[
	{ "type": "YN", "label": "certified", "question": "Do you have a quality certificate?" },
	{
		"type": "FILE",
		"label": "certificate",
		"question": "Send it, please",
		"show_if": { "label": "certified", "value": true }
	}
]
```

- **The workflow waits for the answers:** an AI step writes the list, and **Questions** reads it with an expression, such as `{{ $json.output.questions }}`. Then send the link and use **Wait for Interview**, as above.
- **The agent decides when to ask:** connect **Input Layer** to the AI Agent as a tool, and let the model define **Title**, **Questions** and the respondent. The agent gets the link. Receive the answers in another workflow, with **Input Layer Trigger**.

If something is wrong with the questions, no interview is created. The error lists every problem, and an agent gets it as `error` and `fix`, to correct them and try again.

### Many people at once

The whole workflow pauses in **Wait for Interview**, so it accepts one interview at a time. For many people, create the interviews in one workflow and receive the answers in another one that starts with **Input Layer Trigger**. Use **Client Reference** to know which record each answer belongs to.

### Tests in the editor

Reading the answers in a manual execution does not mark them as collected in Input Layer.

## Compatibility

Tested with n8n 2.38.7.

## Development

```sh
npm install
npm test
npm run lint
npm run build
```

### Release

n8n verifies only packages published by GitHub Actions with provenance, so never publish from your computer.

1. On an up-to-date `main`, run `npm run release` in this folder. It asks for the version, updates the changelog and pushes a tag such as `n8n-v1.0.2`.
2. The tag starts the [Publish n8n nodes](../../.github/workflows/publish.yml) workflow, which tests the package and publishes it on npm.

To publish the version that is already in `package.json`, as in the first release, push its tag instead: `git tag n8n-v1.0.1 && git push origin n8n-v1.0.1`.

## License

[MIT](LICENSE)
