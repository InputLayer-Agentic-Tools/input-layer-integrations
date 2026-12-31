import schema from 'zapier-platform-schema';

import app from '../dist/index.js';

const { errors } = schema.validateAppDefinition(serializable(app));
for (const { property, message } of errors) console.error(`${property}: ${message}`);
if (errors.length) process.exit(1);
console.log('Valid app definition');

/** What Zapier does with the functions before it checks the definition. */
function serializable(value) {
	if (typeof value === 'function') return `$func$${value.length}$f$`;
	if (Array.isArray(value)) return value.map(serializable);
	if (value === null || typeof value !== 'object') return value;
	return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, serializable(item)]));
}
