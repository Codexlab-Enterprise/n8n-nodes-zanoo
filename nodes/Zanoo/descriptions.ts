import type { INodeProperties } from 'n8n-workflow';

const show = (resource: string, operation: string | string[]) => ({
	show: { resource: [resource], operation: Array.isArray(operation) ? operation : [operation] },
});

const CHANNELS = [
	{ name: 'WhatsApp', value: 'whatsapp' },
	{ name: 'Instagram', value: 'instagram' },
	{ name: 'Web Chat', value: 'webchat' },
	{ name: 'Telegram', value: 'telegram' },
];

const PHONE_HINT = 'With country code, like +919876543210';

const idempotencyOption = (resource: string, operation: string): INodeProperties => ({
	displayName: 'Options',
	name: 'options',
	type: 'collection',
	placeholder: 'Add Option',
	default: {},
	displayOptions: show(resource, operation),
	options: [
		{
			displayName: 'Unique Key',
			name: 'idempotencyKey',
			type: 'string',
			default: '',
			description:
				'Something unique to this send, like an order ID. If the workflow runs again with the same key, Zanoo does not message the customer twice.',
		},
	],
});

export const nodeProperties: INodeProperties[] = [
	{
		displayName: 'Resource',
		name: 'resource',
		type: 'options',
		noDataExpression: true,
		options: [
			{ name: 'Contact', value: 'contact' },
			{ name: 'Flow', value: 'flow' },
			{ name: 'Lead', value: 'lead' },
			{ name: 'Message', value: 'message' },
		],
		default: 'message',
	},

	// ── Message ───────────────────────────────────────────────────────────────
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['message'] } },
		options: [
			{
				name: 'Send',
				value: 'send',
				action: 'Send a message',
				description:
					'Send text, a file or quick-reply buttons (WhatsApp: within 24 hours of the customer’s last message)',
			},
			{
				name: 'Send Template',
				value: 'sendTemplate',
				action: 'Send a template message',
				description:
					'Send an approved WhatsApp template, even if the customer has not messaged you',
			},
		],
		default: 'sendTemplate',
	},
	{
		displayName: 'From WhatsApp Number Name or ID',
		name: 'channelAccount',
		type: 'options',
		typeOptions: { loadOptionsMethod: 'getWhatsAppNumbers' },
		default: '',
		description:
			'The number that sends. Optional when your workspace has one number. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
		displayOptions: show('message', 'sendTemplate'),
	},
	{
		displayName: 'Template Name or ID',
		name: 'template',
		type: 'options',
		typeOptions: { loadOptionsMethod: 'getTemplates', loadOptionsDependsOn: ['channelAccount'] },
		required: true,
		default: '',
		description:
			'Approved templates only. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
		displayOptions: show('message', 'sendTemplate'),
	},
	{
		displayName: 'To',
		name: 'to',
		type: 'string',
		required: true,
		default: '',
		placeholder: '+919876543210',
		description: `The customer’s WhatsApp number. ${PHONE_HINT}.`,
		displayOptions: show('message', 'sendTemplate'),
	},
	{
		displayName: 'Template Variables',
		name: 'variables',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true },
		placeholder: 'Add Variable',
		default: {},
		description:
			'One value per placeholder of the template: body {{1}}, {{2}}…, a header {{1}}, or the end of a link button’s URL',
		displayOptions: show('message', 'sendTemplate'),
		options: [
			{
				name: 'variable',
				displayName: 'Variable',
				values: [
					{
						displayName: 'Placeholder Name or ID',
						name: 'key',
						type: 'options',
						typeOptions: {
							loadOptionsMethod: 'getTemplateVariables',
							loadOptionsDependsOn: ['template'],
						},
						default: '',
						description:
							'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
					},
					{ displayName: 'Value', name: 'value', type: 'string', default: '' },
				],
			},
		],
	},
	{
		displayName: 'Header File',
		name: 'headerMedia',
		type: 'collection',
		placeholder: 'Add Header File',
		default: {},
		description:
			'Only for templates that start with an image, video or document. Leave empty to use the file saved with the template.',
		displayOptions: show('message', 'sendTemplate'),
		options: [
			{
				displayName: 'File URL',
				name: 'url',
				type: 'string',
				default: '',
				description: 'A public https link to the file',
			},
			{
				displayName: 'File Name',
				name: 'filename',
				type: 'string',
				default: '',
				description: 'For documents, like invoice-58213.pdf',
			},
		],
	},
	idempotencyOption('message', 'sendTemplate'),

	{
		displayName: 'Channel',
		name: 'channel',
		type: 'options',
		options: CHANNELS,
		default: 'whatsapp',
		displayOptions: show('message', 'send'),
	},
	{
		displayName: 'From Number or Account Name or ID',
		name: 'channelAccount',
		type: 'options',
		typeOptions: { loadOptionsMethod: 'getChannelAccounts', loadOptionsDependsOn: ['channel'] },
		default: '',
		description:
			'Optional when you have one on this channel. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
		displayOptions: show('message', 'send'),
	},
	{
		displayName: 'To',
		name: 'to',
		type: 'string',
		default: '',
		description: `WhatsApp: the phone number (${PHONE_HINT}). Instagram: the customer’s Instagram ID (the "from" of an incoming message). Leave empty when you give a conversation ID.`,
		displayOptions: show('message', 'send'),
	},
	{
		displayName: 'Conversation ID',
		name: 'conversationId',
		type: 'string',
		default: '',
		description:
			'Reply in this conversation (from the Zanoo Trigger). Required for Web Chat and Telegram.',
		displayOptions: show('message', 'send'),
	},
	{
		displayName: 'Message Type',
		name: 'messageType',
		type: 'options',
		options: [
			{ name: 'Audio', value: 'audio' },
			{ name: 'Document', value: 'document' },
			{ name: 'Image', value: 'image' },
			{ name: 'Text', value: 'text' },
			{ name: 'Text With Buttons', value: 'buttons' },
			{ name: 'Video', value: 'video' },
		],
		default: 'text',
		displayOptions: show('message', 'send'),
	},
	{
		displayName: 'Text',
		name: 'text',
		type: 'string',
		typeOptions: { rows: 4 },
		required: true,
		default: '',
		displayOptions: {
			show: { resource: ['message'], operation: ['send'], messageType: ['text', 'buttons'] },
		},
	},
	{
		displayName: 'Buttons',
		name: 'buttons',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true },
		placeholder: 'Add Button',
		default: {},
		description:
			'Up to 3 quick-reply buttons (WhatsApp, Instagram, Telegram). A tap starts a Zanoo Trigger set to "Button Reply".',
		displayOptions: {
			show: { resource: ['message'], operation: ['send'], messageType: ['buttons'] },
		},
		options: [
			{
				name: 'button',
				displayName: 'Button',
				values: [
					{
						displayName: 'ID',
						name: 'id',
						type: 'string',
						default: '',
						description: 'Comes back with the reply',
					},
					{
						displayName: 'Title',
						name: 'title',
						type: 'string',
						default: '',
						description: 'Up to 20 characters',
					},
				],
			},
		],
	},
	{
		displayName: 'File URL',
		name: 'mediaUrl',
		type: 'string',
		required: true,
		default: '',
		description: 'A public https link to the file (up to 16 MB)',
		displayOptions: {
			show: {
				resource: ['message'],
				operation: ['send'],
				messageType: ['image', 'video', 'audio', 'document'],
			},
		},
	},
	{
		displayName: 'Caption',
		name: 'caption',
		type: 'string',
		default: '',
		displayOptions: {
			show: {
				resource: ['message'],
				operation: ['send'],
				messageType: ['image', 'video', 'document'],
			},
		},
	},
	{
		displayName: 'File Name',
		name: 'filename',
		type: 'string',
		default: '',
		displayOptions: {
			show: { resource: ['message'], operation: ['send'], messageType: ['document'] },
		},
	},
	idempotencyOption('message', 'send'),

	// ── Flow ──────────────────────────────────────────────────────────────────
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['flow'] } },
		options: [
			{
				name: 'Start',
				value: 'start',
				action: 'Start a flow for a customer',
				description: 'Start one of your published flows',
			},
		],
		default: 'start',
	},
	{
		displayName: 'Channel',
		name: 'channel',
		type: 'options',
		options: CHANNELS,
		default: 'whatsapp',
		displayOptions: show('flow', 'start'),
	},
	{
		displayName: 'Flow Name or ID',
		name: 'flow',
		type: 'options',
		typeOptions: { loadOptionsMethod: 'getFlows', loadOptionsDependsOn: ['channel'] },
		required: true,
		default: '',
		description:
			'Published flows only. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
		displayOptions: show('flow', 'start'),
	},
	{
		displayName: 'To',
		name: 'to',
		type: 'string',
		default: '',
		description: `WhatsApp: the phone number (${PHONE_HINT}). Instagram: the customer’s Instagram ID. Not used for Web Chat and Telegram.`,
		displayOptions: show('flow', 'start'),
	},
	{
		displayName: 'Conversation ID',
		name: 'conversationId',
		type: 'string',
		default: '',
		description: 'Required for Web Chat and Telegram',
		displayOptions: show('flow', 'start'),
	},
	{
		displayName: 'From Number or Account Name or ID',
		name: 'channelAccount',
		type: 'options',
		typeOptions: { loadOptionsMethod: 'getChannelAccounts', loadOptionsDependsOn: ['channel'] },
		default: '',
		description:
			'Optional when you have one on this channel. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
		displayOptions: show('flow', 'start'),
	},
	{
		displayName: 'Customer Name',
		name: 'contactName',
		type: 'string',
		default: '',
		displayOptions: show('flow', 'start'),
	},
	{
		displayName: 'Flow Variables',
		name: 'flowVariables',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true },
		placeholder: 'Add Variable',
		default: {},
		description: 'Values the flow can use, like product = Kurta',
		displayOptions: show('flow', 'start'),
		options: [
			{
				name: 'variable',
				displayName: 'Variable',
				values: [
					{ displayName: 'Name', name: 'key', type: 'string', default: '' },
					{ displayName: 'Value', name: 'value', type: 'string', default: '' },
				],
			},
		],
	},
	idempotencyOption('flow', 'start'),

	// ── Contact ───────────────────────────────────────────────────────────────
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['contact'] } },
		options: [
			{
				name: 'Create or Update',
				value: 'upsert',
				action: 'Create or update a contact',
				description: 'Create a new record, or update the current one if it already exists (upsert)',
			},
			{ name: 'Get', value: 'get', action: 'Get a contact', description: 'Get a contact by ID' },
			{
				name: 'Get Many',
				value: 'getAll',
				action: 'Get many contacts',
				description: 'Find contacts by phone, name, email or tag',
			},
		],
		default: 'upsert',
	},
	{
		displayName: 'Phone Number',
		name: 'phone',
		type: 'string',
		required: true,
		default: '',
		placeholder: '+919876543210',
		description: `${PHONE_HINT}. This is how Zanoo finds an existing contact.`,
		displayOptions: show('contact', 'upsert'),
	},
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: show('contact', 'upsert'),
		options: [
			{ displayName: 'Name', name: 'name', type: 'string', default: '' },
			{
				displayName: 'Email',
				name: 'email',
				type: 'string',
				placeholder: 'name@email.com',
				default: '',
			},
			{
				displayName: 'Tags',
				name: 'tags',
				type: 'string',
				default: '',
				description: 'Comma-separated. Added to the contact’s tags.',
			},
			{
				displayName: 'Custom Attributes',
				name: 'attributes',
				type: 'fixedCollection',
				typeOptions: { multipleValues: true },
				default: {},
				options: [
					{
						name: 'attribute',
						displayName: 'Attribute',
						values: [
							{ displayName: 'Name', name: 'key', type: 'string', default: '' },
							{ displayName: 'Value', name: 'value', type: 'string', default: '' },
						],
					},
				],
			},
		],
	},
	{
		displayName: 'Contact ID',
		name: 'contactId',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'ct_wa_…',
		displayOptions: show('contact', 'get'),
	},

	// ── Lead ──────────────────────────────────────────────────────────────────
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['lead'] } },
		options: [
			{
				name: 'Assign',
				value: 'assign',
				action: 'Assign a lead',
				description: 'Assign a lead to someone on your team, or unassign it',
			},
			{
				name: 'Create',
				value: 'create',
				action: 'Create a lead',
				description: 'Add a lead; your lead rules run as for any new lead',
			},
			{ name: 'Get', value: 'get', action: 'Get a lead', description: 'Get a lead by ID' },
			{
				name: 'Get Many',
				value: 'getAll',
				action: 'Get many leads',
				description: 'Find leads by phone, name, email, stage or tag',
			},
			{
				name: 'Move Stage',
				value: 'moveStage',
				action: 'Move a lead to a stage',
				description: 'Move a lead to another stage; stage automations run',
			},
		],
		default: 'create',
	},
	{
		displayName: 'Name',
		name: 'name',
		type: 'string',
		default: '',
		description:
			'Leave empty to name the lead after its phone number (or email). Give at least a name, phone or email.',
		displayOptions: show('lead', 'create'),
	},
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: show('lead', 'create'),
		options: [
			{
				displayName: 'Channel',
				name: 'channel',
				type: 'options',
				options: CHANNELS.filter((c) => c.value !== 'telegram'),
				default: 'whatsapp',
			},
			{ displayName: 'Company', name: 'company', type: 'string', default: '' },
			{
				displayName: 'Currency',
				name: 'currency',
				type: 'string',
				default: '',
				placeholder: 'INR',
			},
			{
				displayName: 'Custom Fields',
				name: 'customFields',
				type: 'fixedCollection',
				typeOptions: { multipleValues: true },
				default: {},
				options: [
					{
						name: 'field',
						displayName: 'Field',
						values: [
							{ displayName: 'Name', name: 'key', type: 'string', default: '' },
							{ displayName: 'Value', name: 'value', type: 'string', default: '' },
						],
					},
				],
			},
			{ displayName: 'Deal Value', name: 'value', type: 'number', default: 0 },
			{
				displayName: 'Email',
				name: 'email',
				type: 'string',
				placeholder: 'name@email.com',
				default: '',
			},
			{
				displayName: 'Phone Number',
				name: 'phone',
				type: 'string',
				default: '',
				description: PHONE_HINT,
			},
			{
				displayName: 'Priority',
				name: 'priority',
				type: 'options',
				options: [
					{ name: 'Low', value: 'low' },
					{ name: 'Medium', value: 'medium' },
					{ name: 'High', value: 'high' },
				],
				default: 'medium',
			},
			{
				displayName: 'Stage Name or ID',
				name: 'stage',
				type: 'options',
				typeOptions: { loadOptionsMethod: 'getLeadStages' },
				default: '',
				description:
					'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
			},
			{
				displayName: 'Tags',
				name: 'tags',
				type: 'string',
				default: '',
				description: 'Comma-separated',
			},
		],
	},
	{
		displayName: 'Lead ID',
		name: 'leadId',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'lead_…',
		displayOptions: show('lead', ['get', 'moveStage', 'assign']),
	},
	{
		displayName: 'Stage Name or ID',
		name: 'stage',
		type: 'options',
		typeOptions: { loadOptionsMethod: 'getLeadStages' },
		required: true,
		default: '',
		description:
			'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
		displayOptions: show('lead', 'moveStage'),
	},
	{
		displayName: 'Assign To Name or ID',
		name: 'userId',
		type: 'options',
		typeOptions: { loadOptionsMethod: 'getTeamMembers' },
		default: '',
		description:
			'Leave empty to unassign the lead. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
		displayOptions: show('lead', 'assign'),
	},
	{
		displayName: 'Expected Version',
		name: 'expectedVersion',
		type: 'number',
		default: 0,
		description:
			'Optional: the lead’s version you last saw. If someone changed the lead since, Zanoo refuses the move instead of overwriting their change. 0 = always move.',
		displayOptions: show('lead', 'moveStage'),
	},

	// ── Get many (contacts and leads) ─────────────────────────────────────────
	{
		displayName: 'Return All',
		name: 'returnAll',
		type: 'boolean',
		default: false,
		description: 'Whether to return all results or only up to a given limit',
		displayOptions: { show: { resource: ['contact', 'lead'], operation: ['getAll'] } },
	},
	{
		displayName: 'Limit',
		name: 'limit',
		type: 'number',
		typeOptions: { minValue: 1 },
		default: 50,
		description: 'Max number of results to return',
		displayOptions: {
			show: { resource: ['contact', 'lead'], operation: ['getAll'], returnAll: [false] },
		},
	},
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: { show: { resource: ['contact'], operation: ['getAll'] } },
		options: [
			{
				displayName: 'Phone Number',
				name: 'phone',
				type: 'string',
				default: '',
				placeholder: '+919876543210',
				description: 'Exact match. The country code is required.',
			},
			{
				displayName: 'Search',
				name: 'q',
				type: 'string',
				default: '',
				description: 'Part of a name or email',
			},
			{
				displayName: 'Tag Name or ID',
				name: 'tag',
				type: 'options',
				typeOptions: { loadOptionsMethod: 'getTags' },
				default: '',
				description:
					'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
			},
		],
	},
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: { show: { resource: ['lead'], operation: ['getAll'] } },
		options: [
			{
				displayName: 'Phone Number',
				name: 'phone',
				type: 'string',
				default: '',
				placeholder: '+919876543210',
				description: 'Exact match. The country code is required.',
			},
			{
				displayName: 'Search',
				name: 'q',
				type: 'string',
				default: '',
				description: 'Part of a name, email or company',
			},
			{
				displayName: 'Stage Name or ID',
				name: 'stage',
				type: 'options',
				typeOptions: { loadOptionsMethod: 'getLeadStages' },
				default: '',
				description:
					'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
			},
			{ displayName: 'Tag', name: 'tag', type: 'string', default: '' },
		],
	},
];
