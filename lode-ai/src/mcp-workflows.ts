export type McpWorkflow = { name: string; title: string; argument: string; instructions: string };

export const mcpWorkflows: readonly McpWorkflow[] = [
  {
    name: 'summarize_folder',
    title: 'Summarize this folder',
    argument: 'folder',
    instructions: 'List notes in the folder and follow pagination. Read relevant sections and summarize themes, decisions, and unresolved questions. Use the full share when the input is “Entire project”. Cite substantive claims with heading links and keep quotations exact.',
  },
  {
    name: 'meeting_notes_to_tasks',
    title: 'Turn meeting notes into tasks',
    argument: 'path',
    instructions: 'Read the meeting note and its linked context. Extract action items with stated owners and deadlines. Flag missing owners or dates. Compare with existing tasks, then offer a draft or a batch of precise edits for review when proposal tools are available.',
  },
  {
    name: 'weekly_review',
    title: 'Prepare my weekly review',
    argument: 'week',
    instructions: 'Review the specified week using saved daily notes, project decisions, and task queries. When what_changed is available, page through updates since the start of the week and use the cited decision and commitment sections. Group accomplishments, overdue or blocked work, decisions, and next-week priorities. Cite sources, flag gaps in the share, and offer a draft review note when proposals are enabled.',
  },
  {
    name: 'project_brief',
    title: 'Build a project brief',
    argument: 'topic',
    instructions: 'Search the share for the project or topic. Read relevant sections and follow useful backlinks and outgoing links. Outline the objective, status, milestones, decisions, risks, and next steps. Give heading citations and distinguish recorded facts from suggestions.',
  },
  {
    name: 'review_open_commitments',
    title: 'Review open commitments',
    argument: 'focus',
    instructions: 'Query open tasks and use the project or tag to focus the review. Group overdue, upcoming, and undated work. Include heading links and propose changes when requested.',
  },
];
