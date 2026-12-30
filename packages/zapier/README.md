# Input Layer for Zapier

[Zapier](https://zapier.com) integration of [Input Layer](https://input-layer.com): send an interview to a person, wait for the answers and use them in your Zap.

> In development. It is not in the Zapier directory yet.

## Connection

Create an agent only for Zapier in [Input Layer](https://input-layer.com/app/agents) and paste its API key. Creating another key for the same agent turns off the previous one. OAuth 2 will replace the key before the integration is public.

## Steps

| Type    | Name                    | What it does                                                                         |
| ------- | ----------------------- | ------------------------------------------------------------------------------------ |
| Trigger | **Interview Completed** | Starts when everyone in an interview has answered                                    |
| Trigger | **Interview Expired**   | Starts when the deadline passes before everyone answers                              |
| Action  | **Create Interview**    | Creates the interview from a published model and returns `interview_url`             |
| Action  | **Wait for Interview**  | Pauses the Zap until the interview is completed or expires, then returns the answers |
| Search  | **Get Interview**       | Returns the status, and the answers when the interview is finished                   |

Input Layer sends no email. Send the link with the app that you prefer, such as Gmail or Slack, between **Create Interview** and **Wait for Interview**.

## Good to know

- The deadline is at most 29 days, because Zapier waits for 30 days at most.
- An expired interview also continues the Zap. Use a filter on `status`, which is `completed` or `expired`.
- With more than one respondent, each link is in a field of its own: `respondent_1`, `respondent_2` and so on.
- In a test in the editor, **Wait for Interview** does not wait. It returns made up answers of the same model, so that the next steps can use its fields.

## Development

```sh
npm install
npm test
npm run validate
```

`npm run validate` checks the definition with the schema of Zapier and needs no account. `BASE_URL` changes the address of the API.

## License

[MIT](LICENSE)
