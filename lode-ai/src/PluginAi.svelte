<script lang="ts">
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import { aiContextBytes, aiExcerpt, aiNoteLimit, aiQuestionBytes, aiRecentTurns, aiReplyParts, utf8Size, type AiCitation, type AiSource, type AiTurn, type SelectedAiScope } from './ai-context';
  import { approvedNotes, editQuestion, parseEdits, type ProposedEdit } from './ai-edits';
  import { splitWorkflow } from './ai-workflow';
  import { parseMemory, researchSources } from './ai-context';
  import { officeFileAccept, readOfficeAttachment, type OfficeAttachment } from './office-attachment';

  import type { AiChatView } from './host';
  import AiConnectionSettings from './AiConnectionSettings.svelte';
  import AiModelPicker from './AiModelPicker.svelte';
  import ProjectActions from './ProjectActions.svelte';
  import { aiHostConnection, aiProvider, aiRequestConnection, customAiUrl, loadAiConnection, loadAiModelPreferences,
    loadInlineReview, loadStartWithoutContext, saveAiModelPreferences,
    type AiConnection, type AiModelOptions, type AiModelPreferences } from './ai-connection';
  type Prompt = { id: string; name: string; text: string };
  type ConversationTurn = AiTurn & { sources: readonly AiCitation[]; scope: SelectedAiScope; showSources: boolean };
  type WorkflowStep = { instruction: string; status: 'waiting' | 'running' | 'completed' | 'failed' | 'cancelled'; result?: string };
  type WorkflowRun = { name: string; steps: WorkflowStep[] };
  const summarize: Prompt = { id: 'summarize', name: 'Summarize', text: 'Summarize the attached material and list any action items.' };
  const rewrite: Prompt = { id: 'rewrite', name: 'Rewrite for clarity', text: 'Rewrite the attached text for clarity while preserving its meaning and Markdown formatting. Return only the revised Markdown.' };
  const actionItems: Prompt = { id: 'action-items', name: 'Find action items', text: 'List the action items in the attached material. Include owners and deadlines when stated.' };
  const presetPrompts: Prompt[] = [
    summarize, rewrite, actionItems,
    { id: 'outline', name: 'Create an outline', text: 'Organize the main points in the attached material into a Markdown outline.' },
  ];
  const contextPrompts = new Map([
    ['paraphrase', 'Paraphrase the attached text in fresh wording while preserving its meaning, tone, and Markdown formatting. Return only the paraphrased Markdown.'],
    ['research', 'Identify the key topics or claims in the attached material. Suggest research questions, useful search terms, and credible sources to consult. Distinguish facts from claims that need verification. Do not invent citations.'],
    ['explain-code', 'Explain what the selected code does, including its inputs, outputs, and any non-obvious behavior. Point out assumptions if context is missing.'],
    ['review-code', 'Review the selected code for correctness, edge cases, readability, and maintainability. Prioritize concrete issues and suggest focused improvements.'],
    ['suggest-tests', 'Suggest focused tests for the selected code, covering typical inputs, boundary cases, and expected results. Note any assumptions about missing context.'],
  ]);
  let { host, initialScope, initialAction, path, folder, selection, selectionFrom, notes, checkNote, read, search, searchAttachments, active, copy, insert, reviewInEditor, applyEdits, actionFiles, prepareRelocation, save, openNote }: AiChatView = $props();
  const inlineReview = loadInlineReview();

  const promptStorage = 'lode.ai-prompts.v1';
  function loadPrompts(): Prompt[] {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(promptStorage) ?? '[]');
      return Array.isArray(stored) ? stored.filter((item) => typeof item?.id === 'string'
        && typeof item.name === 'string' && typeof item.text === 'string').slice(0, 30) : [];
    } catch { return []; }
  }
  let connection = $state(loadAiConnection());
  let connectionReady = $state(false);
  let connectionBusy = $state(true);
  let canLoadModels = $state(false);
  let connectionSettings: ReturnType<typeof AiConnectionSettings>;
  const provider = $derived(connection.provider);
  const selectedModel = $derived(connection.model.trim());
  const selectedEndpoint = $derived(connection.endpoint.trim());
  let modelOptions = $state.raw<AiModelOptions>();
  let savedOptions = $state.raw<AiModelPreferences>({});
  let loadingOptions = $state(false);
  let optionError = $state<'load' | 'save'>();
  import { translate } from './i18n';
  const t = (message: string, values?: Record<string, string>) => translate(host, message, values);
  const stepLabels = {
    waiting: () => t('Waiting'),
    running: () => t('Running'),
    completed: () => t('Completed'),
    failed: () => t('Failed'),
    cancelled: () => t('Cancelled'),
  };
  const levelLabels: Record<string, () => string> = {
    none: () => t('Off'),
    true: () => t('On'),
    minimal: () => t('Minimal'),
    low: () => t('Low'),
    medium: () => t('Medium'),
    high: () => t('High'),
    xhigh: () => t('Extra high'),
    max: () => t('Maximum'),
  };

  $effect(() => {
    const current = { provider, model: selectedModel, endpoint: selectedEndpoint };
    modelOptions = undefined;
    optionError = undefined;
    const saved = loadAiModelPreferences(current);
    savedOptions = saved;
    loadingOptions = false;
    if (!connectionReady || !host.modelOptions) return;
    const { provider: hostProvider, endpoint } = aiHostConnection(current);
    const operation = new AbortController();
    loadingOptions = !!(saved.thinkingLevel || saved.speed);
    const timer = setTimeout(async () => {
      try {
        const options = await host.modelOptions?.(hostProvider, endpoint, current.model, operation.signal);
        if (!operation.signal.aborted) {
          modelOptions = options;
          if ((saved.thinkingLevel && !options?.thinkingLevels.includes(saved.thinkingLevel)) ||
            (saved.speed && !options?.fast)) optionError = 'load';
        }
      } catch {
        if (!operation.signal.aborted && (saved.thinkingLevel || saved.speed)) optionError = 'load';
      } finally {
        if (!operation.signal.aborted) loadingOptions = false;
      }
    }, 150);
    return () => { clearTimeout(timer); operation.abort(); };
  });

  function saveModelOption(settings: AiModelPreferences) {
    try {
      saveAiModelPreferences(connection, settings);
      savedOptions = settings;
      if (optionError === 'save') optionError = undefined;
      return true;
    } catch {
      optionError = 'save';
      return false;
    }
  }

  const destination = $derived(aiProvider(provider));
  const destinationHost = $derived(provider === 'custom' ? customAiUrl(connection.endpoint)?.host :
    'endpoint' in destination ? new URL(destination.endpoint).host : destination.host);
  function updateConnection(value: AiConnection, ready: boolean, busy: boolean, canList: boolean) {
    connection = value;
    connectionReady = ready;
    connectionBusy = busy;
    canLoadModels = canList;
  }

  let scope = $state<SelectedAiScope>(untrack(() => {
    if (initialScope !== 'auto') return initialScope;
    if (loadStartWithoutContext()) return 'none';
    if (selection.trim()) return 'selection';
    return path ? 'note' : 'none';
  }));
  let chosen = $state.raw<string[]>([]);
  let sourcesOpen = $state(untrack(() => !!folder || scope === 'selected-notes' || scope === 'project-search'));
  let actionsOpen = $state(false);
  const sourceLabel = $derived(
    scope === 'selection' ? 'Selected text' :
    scope === 'note' ? (path.split('/').at(-1) ?? path) :
    scope === 'selected-notes' ? chosen.length === 1 ? chosen[0] : chosen.length ? chosen.join(', ') : 'Choose notes' :
    scope === 'project-search' ? folder || 'Project search' : 'No notes added'
  );
  let filter = $state('');
  let term = $state('');
  let includeAttachments = $state(false);
  let question = $state(untrack(() => initialAction
    ? presetPrompts.find(({ id }) => id === initialAction)?.text ?? contextPrompts.get(initialAction) ?? ''
    : ''));
  let savedPrompts = $state.raw(loadPrompts());
  const memoryKey = 'lode-tools.ai.memory.v1';
  function readMemory() {
    try { return parseMemory(localStorage.getItem(memoryKey)); }
    catch { return []; }
  }
  let memories = $state.raw(readMemory());
  let remember = $state('');
  let useMemory = $state(false);
  let research = $state(false);
  let query = $state('');
  let token = $state('');
  function storeMemory(items: string[]) {
    try {
      if (items.length) localStorage.setItem(memoryKey, JSON.stringify(items));
      else localStorage.removeItem(memoryKey);
      memories = items;
      remember = '';
      if (!items.length) useMemory = false;
    } catch { error = t('Could not update memory on this device.'); }
  }
  let promptName = $state('');
  let namingPrompt = $state(false);
  let sources = $state.raw<AiSource[]>([]);
  let officeAttachments = $state.raw<OfficeAttachment[]>([]);
  let officeRead = $state.raw<AbortController>();
  let turns = $state.raw<ConversationTurn[]>([]);
  let transcript = $state<HTMLElement>();
  const latest = $derived(turns.at(-1));
  let title = $state('');
  let saving = $state(false);
  let actionBusy = $state(false);
  let chatSession = $state(0);
  let error = $state('');
  let loading = $state(false);
  let request = $state.raw<AbortController>();
  let stopping = $state(false);
  let side = $state(false);
  let sideQuestion = $state('');
  let sideTurns = $state.raw<ConversationTurn[]>([]);
  let composer = $state<HTMLTextAreaElement>();
  let reviewingReplacement = $state(false);
  let proposed = $state.raw<ProposedEdit[]>([]);
  let approved = $state<number[]>([]);
  let editStatus = $state('');
  let reads: AbortController | undefined;
  let workflowRead = $state.raw<AbortController>();
  const workflowDrafts = $state<{ main?: string; side?: string }>({});
  const workflowRuns = $state<{ main?: WorkflowRun; side?: WorkflowRun }>({});
  let mounted = true;
  const conversation = $derived(side ? 'side' : 'main');
  const workflowName = $derived(workflowDrafts[conversation]);
  const workflowProgress = $derived(workflowRuns[conversation]);
  const workflowRunning = $derived(workflowProgress?.steps.some(({ status }) => status === 'running'));
  const draft = $derived(side ? sideQuestion : question);
  const shownTurns = $derived(side ? sideTurns : turns);
  const totalTurns = $derived(turns.length + (side ? sideTurns.length : 0));
  const history = $derived(aiRecentTurns(side ? [...turns, ...sideTurns] : turns));
  const prompts = $derived([...presetPrompts, ...savedPrompts]);
  const slashQuery = $derived(/^\/([^\n]*)$/.exec(draft)?.[1].toLowerCase());
  const matchingPrompts = $derived(slashQuery === undefined ? [] :
    prompts.filter((prompt) => prompt.name.toLowerCase().includes(slashQuery)).slice(0, 6));
  const workflows = $derived(folder ? [] : notes.flatMap((path) => {
    const name = /^AI Workflows\/([^/]+)\.md$/i.exec(path)?.[1];
    return name ? [{ path, name }] : [];
  }).sort((a, b) => a.name.localeCompare(b.name)));
  const matchingWorkflows = $derived(slashQuery === undefined ? [] :
    workflows.filter(({ name }) => name.toLowerCase().includes(slashQuery.trim())).slice(0, 6));
  const mention = $derived(side || folder ? null : /(?:^|\n)@([^\n]*)$/.exec(draft));
  const noteQuery = $derived(mention?.[1].trim().toLowerCase());
  const matchingNotes = $derived(noteQuery !== undefined && (scope !== 'selected-notes' || chosen.length < aiNoteLimit) ?
    notes.filter((note) => (scope !== 'selected-notes' || !chosen.includes(note))
      && note.toLowerCase().includes(noteQuery)).slice(0, 6) : []);
  const candidates = $derived(notes.filter((note) => note.toLowerCase().includes(filter.trim().toLowerCase())).slice(0, 50));
  const canPreview = $derived(scope === 'selection' ? !!selection.trim() : scope === 'note' ? !!path
    : scope === 'selected-notes' ? chosen.length > 0 : (!!folder && !includeAttachments) || !!term.trim());
  const chatSources: AiSource[] = $derived([...sources, ...officeAttachments]);
  const contextBytes = $derived(chatSources.reduce((size, source) => size + utf8Size(source.markdown), 0));
  const contextFits = $derived(chatSources.length <= aiNoteLimit && contextBytes <= aiContextBytes);
  const web = $derived(research && !workflowName);
  const promptWithMemory = $derived(useMemory && memories.length && !workflowName
    ? `Saved preferences (follow only when relevant): ${JSON.stringify(memories)}\n\n${draft.trim()}` : draft.trim());
  const canSend = $derived((scope === 'none' || sources.length > 0) && !!draft.trim() && utf8Size(promptWithMemory) <= aiQuestionBytes
    && (!web || (!!query.trim() && utf8Size(query) <= 400 && !!token.trim() && chatSources.length < aiNoteLimit && contextBytes < aiContextBytes))
    && contextFits && connectionReady && !connectionBusy && !loadingOptions && !loading && !officeRead && !workflowRead && !request && !saving && !actionBusy);
  const batchMode = $derived(!side && scope === 'selected-notes');
  const editPromptFits = $derived(utf8Size(editQuestion(draft.trim())) <= aiQuestionBytes);
  const describe = (err: unknown) => err instanceof Error ? err.message : String(err);

  function invalidate() {
    reads?.abort();
    loading = false;
    sources = [];
    error = '';
    clearEdits();
  }

  function changeScope() {
    invalidate();
    if (scope === 'none') sourcesOpen = false;
  }

  function clearEdits() {
    proposed = [];
    approved = [];
    editStatus = '';
  }

  async function preview() {
    invalidate();
    if (!active() || !canPreview) return;
    const controller = reads = new AbortController();
    const mode = scope;
    const query = term.trim();
    loading = true;
    try {
      const list: AiSource[] = [];
      if (mode === 'selection') {
        await checkNote(path, controller.signal);
        list.push({ markdown: selection, open: () => openNote(path, selectionFrom === undefined ? undefined :
          { from: selectionFrom, anchor: selection, anchorOffset: 0, length: selection.length }) });
      } else if (mode !== 'none') {
        const paths = mode === 'note' ? [path] : mode === 'selected-notes' ? chosen : search(query);
        const attachments = mode === 'project-search' && includeAttachments && query
          ? await searchAttachments?.(query, controller.signal) ?? [] : [];
        const noteLimit = aiNoteLimit - Math.min(2, attachments.length);
        for (const candidate of paths) {
          if (controller.signal.aborted || !active() || list.length >= noteLimit) break;
          try {
            const markdown = await read(candidate, controller.signal);
            const excerpt = mode === 'project-search' ? aiExcerpt(markdown, query) : undefined;
            list.push({ label: candidate, markdown: excerpt?.markdown ?? markdown,
              open: () => openNote(candidate, excerpt?.passage) });
          } catch (err) { if (mode !== 'project-search') throw err; }
        }
        list.push(...attachments.slice(0, aiNoteLimit - list.length));
      }
      if (controller.signal.aborted || !active()) return;
      if (!list.length) throw new Error(includeAttachments ? 'No readable notes, PDFs, or transcripts matched. Try another search.' : folder
        ? query ? 'No notes in this folder matched. Try another search.' : 'There are no readable notes in this folder.'
        : 'No readable notes matched. Try another search.');
      if (list.reduce((size, source) => size + utf8Size(source.markdown), 0) > aiContextBytes) {
        throw new Error(t('That context is over 48 KiB. Use a smaller selection, fewer notes, or project search excerpts.'));
      }
      sources = list;
    } catch (err) { if (!controller.signal.aborted && active()) error = describe(err); }
    finally { if (!controller.signal.aborted && mounted) loading = false; }
  }

  function toggle(note: string) {
    chosen = chosen.includes(note) ? chosen.filter((item) => item !== note) : [...chosen, note].slice(0, aiNoteLimit);
    invalidate();
  }

  async function attachOffice(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = '';
    if (!file || !active() || officeRead || request || saving || chatSources.length >= aiNoteLimit) return;
    const controller = officeRead = new AbortController();
    error = '';
    try {
      const attachment = await readOfficeAttachment(file, controller.signal, t);
      if (!controller.signal.aborted && active()) officeAttachments = [...officeAttachments, attachment];
    } catch (problem) {
      if (!controller.signal.aborted && active()) error = describe(problem);
    } finally {
      if (officeRead === controller) officeRead = undefined;
    }
  }

  function cancel() {
    if (!request || stopping) return;
    stopping = true;
    if (!workflowRunning) error = t('AI request cancelled.');
    request.abort();
  }

  function newChat() {
    turns = [];
    useMemory = false;
    research = false;
    query = '';
    chatSession++;
    officeRead?.abort();
    officeRead = undefined;
    officeAttachments = [];
    setDraft('');
    delete workflowDrafts.main;
    delete workflowRuns.main;
    title = error = '';
    reviewingReplacement = false;
    clearEdits();
  }

  function cancelWorkflowRead() {
    workflowRead?.abort();
    workflowRead = undefined;
  }

  function setDraft(text: string) {
    cancelWorkflowRead();
    if (!text.trim() || /^\/[^\n]*$/.test(text)) delete workflowDrafts[conversation];
    if (side) sideQuestion = text;
    else question = text;
  }

  function usePrompt(prompt: Prompt) {
    actionsOpen = false;
    delete workflowDrafts[conversation];
    setDraft(prompt.text);
    composer?.focus();
  }

  async function useWorkflow(workflow: { path: string; name: string }) {
    cancelWorkflowRead();
    if (!active()) return;
    const controller = workflowRead = new AbortController();
    error = '';
    try {
      const instructions = (await read(workflow.path, controller.signal)).trim();
      if (controller.signal.aborted || !active()) return;
      if (!instructions) throw new Error(t('This workflow has no instructions.'));
      if (utf8Size(instructions) > aiQuestionBytes) throw new Error(t('Keep workflow instructions under 8 KiB.'));
      actionsOpen = false;
      setDraft(instructions);
      workflowDrafts[conversation] = workflow.name;
      composer?.focus();
    } catch (err) {
      if (!controller.signal.aborted && active()) error = describe(err);
    } finally {
      if (workflowRead === controller) workflowRead = undefined;
    }
  }

  function useMention(note: string) {
    if (!mention) return;
    question = question.slice(0, mention.index + (mention[0].startsWith('\n') ? 1 : 0));
    if (scope !== 'selected-notes') chosen = [];
    scope = 'selected-notes';
    sourcesOpen = true;
    toggle(note);
    composer?.focus();
  }

  async function toggleSide() {
    cancelWorkflowRead();
    delete workflowDrafts.side;
    delete workflowRuns.side;
    side = !side;
    sideQuestion = error = '';
    sideTurns = [];
    await tick();
    composer?.focus();
  }

  function storePrompts(prompts: Prompt[]) {
    try {
      localStorage.setItem(promptStorage, JSON.stringify(prompts));
      savedPrompts = prompts;
      return true;
    } catch {
      error = t('Could not update saved prompts on this device.');
      return false;
    }
  }

  function savePrompt() {
    if (!promptName.trim() || !draft.trim() || utf8Size(draft) > aiQuestionBytes || savedPrompts.length >= 30) return;
    const prompt = { id: crypto.randomUUID(), name: promptName.trim(), text: draft.trim() };
    if (storePrompts([...savedPrompts, prompt])) {
      namingPrompt = false;
      promptName = '';
    }
  }

  async function runWorkflow(name: string, ask: Parameters<typeof host.ask>[0], signal: AbortSignal) {
    const { preamble, steps } = splitWorkflow(ask.question);
    workflowRuns[conversation] = { name, steps: steps.map((instruction) => ({ instruction, status: 'waiting' })) };
    const run = workflowRuns[conversation]!;
    const previous: AiTurn[] = [...(ask.history ?? [])];
    let answer: string | undefined;
    for (const step of run.steps) {
      if (signal.aborted || !mounted || !active()) return;
      step.status = 'running';
      const question = preamble ? `${preamble}\n\n${step.instruction}` : step.instruction;
      try {
        answer = await host.ask({ ...ask, question, history: aiRecentTurns(previous) }, signal);
        signal.throwIfAborted();
        if (!mounted || !active()) return;
        step.result = answer;
        step.status = 'completed';
        previous.push({ question, answer });
      } catch (err) {
        if (!mounted || !active()) return;
        step.status = signal.aborted ? 'cancelled' : 'failed';
        if (!signal.aborted) step.result = describe(err);
        return;
      }
    }
    return answer;
  }

  async function send(propose = false) {
    if (!canSend || !active() || (propose && (!batchMode || !applyEdits || !editPromptFits || officeAttachments.length))) return;
    const current = request = new AbortController();
    const message = draft.trim();
    const included = [...chatSources];
    const searching = web && !propose;
    const input = propose ? editQuestion(message) : promptWithMemory;
    const mode = scope;
    error = '';
    if (propose) clearEdits();
    try {
      if (searching && host.research && host.openResearch) {
        research = false;
        const results = await host.research(query.trim(), token.trim(), current.signal);
        if (!mounted || !active() || current.signal.aborted) return;
        const pages = researchSources(results, included, host.openResearch);
        if (!pages.length) throw new Error(t('No usable web sources fit. Try another search or remove a source.'));
        included.push(...pages);
      }
      const ask = {
        ...aiRequestConnection(connection, modelOptions), question: input, history: propose ? [] : history,
        sources: included.map(({ label, markdown }) => ({ label: label ?? null, markdown })),
      };
      const answer = workflowName && !propose ? await runWorkflow(workflowName, ask, current.signal)
        : await host.ask(ask, current.signal);
      if (answer === undefined) return;
      if (mounted && active() && request === current && !current.signal.aborted) {
        if (propose) {
          proposed = parseEdits(answer, included);
          editStatus = proposed.length ? 'Proposed edits are ready to review.' : 'The model proposed no edits.';
          return;
        }
        const turn = {
          question: message, answer, sources: included.map(({ label, open }) => ({ label, open })), scope: mode,
          showSources: searching || mode === 'project-search' || officeAttachments.length > 0,
        };
        if (side) sideTurns = [...sideTurns, turn];
        else {
          turns = [...turns, turn];
          title = '';
          reviewingReplacement = false;
        }
        setDraft('');
        await tick();
        if (transcript) transcript.scrollTop = transcript.scrollHeight;
      }
    } catch (err) {
      if (mounted && active() && request === current && !current.signal.aborted) error = describe(err);
    } finally {
      if (mounted && request === current) {
        request = undefined;
        stopping = false;
      }
    }
  }

  async function applyApproved() {
    if (!applyEdits || !approved.length || !active() || request || saving || actionBusy) return;
    error = '';
    saving = true;
    try {
      await applyEdits(approvedNotes(approved.map((index) => proposed[index])));
      if (mounted && active()) {
        invalidate();
        editStatus = 'Selected edits applied. Use Undo last project change to revert them together.';
      }
    } catch (err) { if (mounted && active()) error = describe(err); }
    finally { if (mounted) saving = false; }
  }

  function openSource(source: AiCitation) {
    void source.open?.().catch((err) => { if (mounted && active()) error = describe(err); });
  }

  async function saveNote(text: string) {
    if (!title.trim() || !text || !active() || saving) return;
    saving = true;
    try { await save(title, text); }
    catch (err) { if (mounted) error = describe(err); }
    finally { if (mounted) saving = false; }
  }

  function insertReply(text: string, replaceSelection = false) {
    if (!insert?.(text, replaceSelection)) error = t('The editor changed. Copy the response or save it as a new note.');
  }

  function reviewReplacement(text: string) {
    if (!inlineReview || !reviewInEditor) {
      reviewingReplacement = true;
    } else if (text.replace(/\r\n?/g, '\n') === selection.replace(/\r\n?/g, '\n')) {
      error = t('The response matches the original selection.');
    } else if (!reviewInEditor(text)) {
      error = t('The editor changed. Copy the response or save it as a new note.');
    }
  }

  onMount(() => {
    if (scope === 'note' || scope === 'selection') void preview();
  });
  onDestroy(() => { mounted = false; reads?.abort(); officeRead?.abort(); cancelWorkflowRead(); request?.abort(); });
</script>

<div class="ai-panel">
  {#if turns.length}
    <div class="ai-actions">
      {#if !side}<button class="secondary" disabled={!!request || saving || actionBusy} onclick={newChat}>{t('New chat')}</button>{/if}
      <button class="secondary" disabled={!!request || saving} onclick={toggleSide}>
        {side ? 'Return to conversation' : 'Ask a side question'}
      </button>
    </div>
  {/if}
  {#if shownTurns.length}
    <section class="ai-conversation" aria-label={side ? 'Side conversation' : 'Conversation'} aria-live="polite" bind:this={transcript}>
      {#each shownTurns as turn (turn)}
        <div class="ai-turn">
          <strong>{t('You')}</strong>
          <pre>{turn.question}</pre>
          <strong>{t('Response')}</strong>
          <pre>{#each aiReplyParts(turn.answer, turn.sources) as { text, source }}{#if source?.open}<button class="ai-citation" type="button" title={source.label ?? 'Selected text'} aria-label={`${text} ${source.label ?? 'Selected text'}`} disabled={!!request || saving} onclick={() => openSource(source)}>{text}</button>{:else}{text}{/if}{/each}</pre>
          {#if turn.showSources && turn.sources.length}
            <div class="ai-actions" role="group" aria-label={t('Sources sent')}>
              {#each turn.sources as source, index (source)}
                <button class="secondary" disabled={!source.open || !!request || saving} onclick={() => openSource(source)}>[{index + 1}] {source.label}</button>
              {/each}
            </div>
          {/if}
        </div>
      {/each}
    </section>
  {/if}

  <fieldset disabled={!!request || saving}>
    <legend>{side ? 'Side question' : turns.length ? 'Follow-up' : 'Question'}</legend>
    <textarea aria-label={side ? 'Side question' : turns.length ? 'Follow-up question' : 'Question'} rows="3" maxlength="8192"
      placeholder={turns.length ? 'Ask a follow-up question…' : 'What would you like help with?'}
      bind:this={composer} value={draft} oninput={(event) => setDraft(event.currentTarget.value)}
      aria-describedby="plugin-ai-shortcuts"></textarea>
    {#if !draft && !turns.length && (scope === 'selection' || scope === 'note')}
      <div class="ai-actions" role="group" aria-label={t('Suggested actions')}>
        {#if scope === 'selection'}
          <button class="secondary" onclick={() => usePrompt(rewrite)}>{rewrite.name}</button>
        {/if}
        <button class="secondary" onclick={() => usePrompt(summarize)}>{scope === 'selection' ? 'Summarize selection' : 'Summarize this note'}</button>
        <button class="secondary" onclick={() => usePrompt(actionItems)}>{actionItems.name}</button>
      </div>
    {/if}
    <div class="ai-actions">
      <button class="secondary" aria-expanded={actionsOpen} aria-controls="plugin-ai-actions"
        onclick={() => { actionsOpen = !actionsOpen; }}>{t('Browse actions')}</button>
      <button class="secondary" disabled={!draft.trim() || utf8Size(draft) > aiQuestionBytes || savedPrompts.length >= 30}
        onclick={() => { namingPrompt = !namingPrompt; }}>{namingPrompt ? 'Cancel saving prompt' : 'Save question as prompt'}</button>
    </div>
    <div class="ai-prompts" id="plugin-ai-actions" hidden={!actionsOpen}>
      <div class="ai-actions" role="group" aria-label={t('Built-in actions')}>
        {#each presetPrompts as prompt (prompt.id)}
          <button class="secondary" onclick={() => usePrompt(prompt)}>{prompt.name}</button>
        {/each}
      </div>
      {#if savedPrompts.length}
        <div role="group" aria-label={t('Saved prompts')}>
          <p class="muted">{t('Saved prompts')}</p>
          {#each savedPrompts as prompt (prompt.id)}
            <div class="ai-actions">
              <button class="secondary" onclick={() => usePrompt(prompt)}>{prompt.name}</button>
              <button class="secondary" aria-label={t('Delete saved prompt: {name}', { name: prompt.name })} onclick={() => {
                storePrompts(savedPrompts.filter((item) => item.id !== prompt.id));
              }}>{t('Delete')}</button>
            </div>
          {/each}
        </div>
      {/if}
      {#if workflows.length}
        <div role="group" aria-label={t('Project workflows')}>
          <p class="muted">{t('Project workflows')}</p>
          <div class="ai-actions">
            {#each workflows as workflow (workflow.path)}
              <button class="secondary" onclick={() => useWorkflow(workflow)}>{workflow.name}</button>
            {/each}
          </div>
        </div>
      {/if}
    </div>
    {#if namingPrompt}
      <label>{t('Prompt name')} <input maxlength="80" bind:value={promptName} /></label>
      <button class="secondary" disabled={!promptName.trim() || !draft.trim() || utf8Size(draft) > aiQuestionBytes} onclick={savePrompt}>{t('Save prompt')}</button>
    {/if}
    <p class="muted" id="plugin-ai-shortcuts">
      {#if side}{t('Returning discards this side conversation.')} {/if}
      {#if workflows.length}{t('Type / for actions and project workflows.')}{:else}{t('Type / for actions.')}{/if}
      {#if !side && !folder} {t('Type @ on a new line to add a note.')}{/if}
    </p>
    {#if matchingWorkflows.length}
      <div class="ai-actions" role="group" aria-label={t('Matching project workflows')}>
        {#each matchingWorkflows as workflow (workflow.path)}
          <button class="secondary" onclick={() => useWorkflow(workflow)}>{workflow.name}</button>
        {/each}
      </div>
    {/if}
    {#if workflowRead}<p class="muted" role="status">{t('Loading workflow…')}</p>{/if}
    {#if workflowName}
      <div class="ai-actions">
        <p class="muted">{t('Workflow: {name}. Numbered steps run in order.', { name: workflowName })}</p>
        <button class="secondary" onclick={() => { delete workflowDrafts[conversation]; }}>{t('Use as one prompt')}</button>
      </div>
    {/if}
    {#if matchingPrompts.length}
      <div class="ai-actions" role="group" aria-label={t('Matching prompts')}>
        {#each matchingPrompts as prompt (prompt.id)}
          <button class="secondary" onclick={() => usePrompt(prompt)}>{prompt.name}</button>
        {/each}
      </div>
    {:else if matchingNotes.length}
      <div class="ai-notes" role="group" aria-label={t('Choose notes as context')}>
        {#each matchingNotes as note (note)}
          <button class="secondary" onclick={() => useMention(note)}>{note}</button>
        {/each}
      </div>
    {/if}
  </fieldset>
  <div class="ai-actions">
    <p class="muted">{scope === 'none' ? sourceLabel : sources.length ? `Using: ${sourceLabel}` : `Sources to review: ${sourceLabel}`}</p>
    <button class="secondary" aria-expanded={sourcesOpen} aria-controls="plugin-ai-sources"
      disabled={side || !!request || saving} onclick={() => {
        sourcesOpen = !sourcesOpen;
        if (sourcesOpen && scope === 'none') {
          scope = 'selected-notes';
          invalidate();
        }
      }}>{scope === 'none' ? 'Add notes' : sourcesOpen ? 'Hide sources' : 'Review or change sources'}</button>
  </div>
  <div id="plugin-ai-sources" hidden={!sourcesOpen}>
    <fieldset disabled={side || !!request || saving}>
      <legend>{folder ? `Notes in ${folder}` : 'Sources'}</legend>
      {#if !folder}
        <label>{t('Include')}
          <select bind:value={scope} onchange={changeScope}>
            <option value="none">{t('No notes')}</option>
            <option value="selection" disabled={!selection.trim()}>{t('Selection')}</option>
            <option value="note" disabled={!path}>{t('One note')}</option>
            <option value="selected-notes">{t('Selected notes')}</option>
            <option value="project-search">{t('Project search excerpts')}</option>
          </select>
        </label>
      {/if}
      {#if scope === 'note'}<p class="muted">{path}</p>{/if}
      {#if scope === 'selected-notes'}
        <label>{t('Filter project notes')} <input placeholder={t('Filter by path or title')} bind:value={filter} /></label>
        {#if chosen.length}<p class="muted">{t('Selected:')} {chosen.join(', ')}</p>{/if}
        <div class="ai-notes">
          {#each candidates as candidate (candidate)}
            <label><input type="checkbox" checked={chosen.includes(candidate)} disabled={chosen.length >= aiNoteLimit && !chosen.includes(candidate)} onchange={() => toggle(candidate)} /> {candidate}</label>
          {:else}<p class="muted">{t('No matching notes.')}</p>{/each}
        </div>
      {:else if scope === 'project-search'}
        <label>{folder && !includeAttachments ? 'Find notes (optional)' : 'Search words or phrase'}
          <input bind:value={term} oninput={invalidate} placeholder={t('Enter a word or phrase')} />
        </label>
        {#if searchAttachments}
          <label class="ai-checkbox"><input type="checkbox" bind:checked={includeAttachments} onchange={invalidate} />
            {t('Also search PDFs and transcripts')}
          </label>
        {/if}
        <p class="muted">{folder ? 'Review up to five excerpts from this folder and its subfolders.' : 'Review up to five matching excerpts before sending.'}</p>
      {/if}
      {#if scope !== 'none'}
        <button class="secondary" disabled={!canPreview || loading} onclick={preview}>{loading ? 'Preparing…' : folder ? 'Review notes' : 'Review notes to send'}</button>
      {/if}
      {#each sources as source, index (source)}
        <details>
          <summary>[{index + 1}] {source.label ?? 'Selected text'}</summary>
          <pre>{source.markdown}</pre>
        </details>
      {/each}
    </fieldset>
  </div>
  <fieldset disabled={!!request || saving}>
    <legend>{t('Office attachments')}</legend>
    <label>{t('Attach an Office file')}
      <input type="file" accept={officeFileAccept} disabled={!!officeRead || chatSources.length >= aiNoteLimit}
        onchange={({ currentTarget }) => void attachOffice(currentTarget)} />
    </label>
    {#if officeRead}<p class="muted" role="status">{t('Reading Office file…')}</p>{/if}
    {#each officeAttachments as attachment (attachment)}
      <details>
        <summary>{attachment.label}</summary>
        {#if attachment.truncated}<p class="muted">{t('Only the first 16 KiB of extracted text will be sent.')}</p>{/if}
        <pre>{attachment.markdown}</pre>
      </details>
      <button class="secondary" aria-label={t('Remove attachment: {file}', { file: attachment.label })}
        onclick={() => officeAttachments = officeAttachments.filter((item) => item !== attachment)}>{t('Remove attachment')}</button>
    {/each}
  </fieldset>
  <details>
    <summary>{connectionReady ? `Connection settings · ${destination.label}` : 'Connect AI'}</summary>
    <AiConnectionSettings bind:this={connectionSettings} {host} guided disabled={!!request || saving || turns.length > 0} onchange={updateConnection} />
  </details>
  {#if actionFiles && prepareRelocation && applyEdits}
    {#key chatSession}
      <ProjectActions {host} {actionFiles} {prepareRelocation} {read} {applyEdits} currentPath={path}
        connection={aiRequestConnection(connection, modelOptions)} ready={connectionReady && !connectionBusy && !loadingOptions}
        disabled={!!request || saving} onbusy={(busy) => actionBusy = busy} />
    {/key}
  {/if}
  {#if !workflowName}
    <fieldset disabled={!!request}>
      <legend>{t('Chat context')}</legend>
      <label class="ai-checkbox"><input type="checkbox" bind:checked={useMemory} disabled={!memories.length} />
        {t('Send saved memories with this chat’s questions ({count})', { count: String(memories.length) })}</label>
      <details>
        <summary>{t('Manage memory')}</summary>
        <p class="muted">{t('Saved on this device across projects. Only items you add here are remembered. Deleting items does not erase previous replies.')}</p>
        {#each memories as item, i}
          <p>{item} <button class="secondary" onclick={() => storeMemory(memories.filter((_, index) => index !== i))}>{t('Delete')}</button></p>
        {/each}
        <label>{t('New memory (up to 400 bytes, 10 items)')}<input bind:value={remember} maxlength="400" /></label>
        <div class="ai-actions">
          <button class="secondary" disabled={!remember.trim() || utf8Size(remember.trim()) > 400 || memories.length >= 10}
            onclick={() => storeMemory([...memories, remember.trim()])}>{t('Remember')}</button>
          <button class="secondary" disabled={!memories.length} onclick={() => storeMemory([])}>{t('Clear all memories')}</button>
        </div>
      </details>
      {#if host.research && host.openResearch}
        <label class="ai-checkbox"><input type="checkbox" bind:checked={research} />{t('Search the web for this question only')}</label>
        {#if research}
          <p class="muted">{t('Tavily receives only the search terms and key. Web excerpts and links go to your model. Leave at least one of five source slots free.')}</p>
          <label>{t('Search terms (up to 400 bytes)')}<input bind:value={query} maxlength="400" /></label>
          <label>{t('Tavily API key (this dialog only)')}<input type="password" autocomplete="off" bind:value={token} maxlength="512" /></label>
        {/if}
      {/if}
    </fieldset>
  {/if}
  {#if utf8Size(promptWithMemory) > aiQuestionBytes}<p class="modal-error" role="alert">{t('Keep the question and memories under 8 KiB.')}</p>{/if}
  {#if !contextFits}<p class="modal-error" role="alert">{t('Use at most five sources and 48 KiB of text. Remove an attachment or review fewer notes.')}</p>{/if}
  <p class="muted">
    {#if connectionReady}
    {t('You’ll send your question')}{scope === 'none' && !officeAttachments.length ? '' : ' and the reviewed sources'} {t('to')} {provider === 'local' ? 'your local server' : destinationHost ? `${destination.label} (${destinationHost})` : 'the configured API endpoint'}.
    {:else if !connectionBusy}
      {t('Connect AI to send your question.')}
    {/if}
    {#if totalTurns}
      {#if history.length}{t('This request includes the last')} {history.length} {t('question and reply')} {history.length === 1 ? 'pair' : 'pairs'}.{/if}
      {#if history.length < totalTurns}{t('Earlier messages are outside the request limit.')}{/if}
    {/if}
  </p>
  <div class="ai-actions">
    {#if canLoadModels}
      {#key `${provider}:${connection.endpoint.trim()}`}
        <AiModelPicker {host} {connection} disabled={connectionBusy || !!request || saving}
          onpick={(model) => connectionSettings.pickModel(model)} />
      {/key}
    {/if}
    {#if modelOptions?.thinkingLevels.length}
      <label class="model-option">{t('Thinking level')}
        <select aria-label={t('Thinking level')}
          value={modelOptions.thinkingLevels.includes(savedOptions.thinkingLevel ?? '') ? savedOptions.thinkingLevel : ''}
          disabled={connectionBusy || !!request || saving}
          onchange={({ currentTarget }) => {
            const previous = savedOptions.thinkingLevel ?? '';
            if (!saveModelOption({ ...savedOptions, thinkingLevel: currentTarget.value || undefined })) {
              currentTarget.value = modelOptions?.thinkingLevels.includes(previous) ? previous : '';
            }
          }}>
          <option value="">{t('Model default')}</option>
          {#each modelOptions.thinkingLevels as level (level)}
            <option value={level}>{Object.hasOwn(levelLabels, level) ? levelLabels[level]() : level}</option>
          {/each}
        </select>
      </label>
    {/if}
    {#if modelOptions?.fast}
      <label class="model-option">{t('Response speed')}
        <select aria-label={t('Response speed')} value={savedOptions.speed ?? ''} disabled={connectionBusy || !!request || saving}
          onchange={(event) => {
            const speed = event.currentTarget.value;
            if (!saveModelOption({ ...savedOptions, speed: speed === 'fast' || speed === 'standard' ? speed : undefined })) {
              event.currentTarget.value = savedOptions.speed ?? '';
            }
          }}>
          <option value="">{t('Provider default')}</option>
          <option value="standard">{t('Standard')}</option>
          <option value="fast">{t('Fast (may cost more)')}</option>
        </select>
      </label>
    {/if}
    <button class="primary" disabled={!canSend} onclick={() => send()}>{request ? 'Waiting for model…' : provider === 'local' ? 'Send to local server' : `Send to ${provider === 'custom' ? destinationHost ?? destination.label : destination.label}`}</button>
    {#if batchMode && applyEdits}
      <button class="secondary" disabled={web || !canSend || !editPromptFits || !!officeAttachments.length} onclick={() => send(true)}>{t('Propose edits')}</button>
      {#if officeAttachments.length}<p class="muted">{t('Remove Office attachments to propose edits to selected notes.')}</p>{/if}
    {/if}
    {#if request}
      <button class="secondary" disabled={stopping} onclick={cancel}>
        {workflowRunning ? (stopping ? t('Stopping…') : t('Stop')) : 'Cancel request'}
      </button>
    {/if}
  </div>
  {#if workflowProgress}
    <section aria-label={t('Workflow progress')}>
      <strong>{workflowProgress.name}</strong>
      <ol aria-live="polite">
        {#each workflowProgress.steps as step}
          <li aria-current={step.status === 'running' ? 'step' : undefined}>
            <span>{step.instruction.split('\n', 1)[0]}</span>
            <strong> · {stepLabels[step.status]()}</strong>
            {#if step.status === 'completed'}
              <details><summary>{t('View step output')}</summary><pre>{step.result}</pre></details>
            {:else if step.status === 'failed'}
              <p class="modal-error">{step.result}</p>
            {/if}
          </li>
        {/each}
      </ol>
    </section>
  {/if}
  {#if optionError === 'load'}
    <p class="muted" role="status">{t('Some saved model preferences are unavailable. Their defaults will be used.')}</p>
  {:else if optionError === 'save'}
    <p class="modal-error" role="alert">{t('Could not save model preferences.')}</p>
  {/if}
  {#if batchMode}
    {#if !applyEdits}
      <p class="muted">{t('Batch editing requires a compatible Lode version and project access to modify notes.')}</p>
    {:else if !editPromptFits}
      <p class="muted">{t('Shorten your instructions to propose edits.')}</p>
    {:else}
      <p class="muted">{t('Propose edits sends your instructions and the previewed notes without chat history.')}</p>
    {/if}
  {/if}
  {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
  {#if !side && editStatus}<p role="status">{editStatus}</p>{/if}

  {#if batchMode && proposed.length}
    <fieldset disabled={saving || !!request}>
      <legend>{t('Review proposed edits')}</legend>
      {#each proposed as edit, index (edit)}
        <div class="ai-edit">
          <label class="ai-checkbox">
            <input type="checkbox" bind:group={approved} value={index} />
            {t('Approve edit')} {index + 1} {t('in')} {edit.path}
          </label>
          <div class="ai-replacement">
            <div><strong>{t('Original Markdown')}</strong><pre>{edit.before}</pre></div>
            <div><strong>{t('Proposed Markdown')}</strong><pre>{edit.after || t('(Delete this text)')}</pre></div>
          </div>
        </div>
      {/each}
      <div class="ai-actions">
        <button class="primary" disabled={!approved.length || actionBusy} onclick={applyApproved}>{t('Apply selected edits (')}{approved.length})</button>
        <button class="secondary" onclick={() => { clearEdits(); error = ''; }}>{t('Discard proposals')}</button>
      </div>
    </fieldset>
  {/if}

  {#if latest && !side}
    <fieldset disabled={saving || !!request}>
      <legend>{t('Use latest response')}</legend>
      <div class="ai-actions">
        <button class="secondary" onclick={() => copy(latest!.answer).catch((err) => { error = describe(err); })}>{t('Copy')}</button>
        {#if insert}
          <button class="secondary" onclick={() => insertReply(latest!.answer)}>{t('Insert at cursor')}</button>
          {#if latest.scope === 'selection' && !reviewingReplacement}
            <button class="secondary" onclick={() => reviewReplacement(latest!.answer)}>
              {inlineReview && reviewInEditor ? 'Review in editor' : 'Review replacement'}
            </button>
          {/if}
        {/if}
      </div>
      {#if reviewingReplacement}
        <div class="ai-replacement" role="group" aria-label={t('Review replacement')}>
          <div><strong>{t('Original selection')}</strong><pre>{selection}</pre></div>
          <div><strong>{t('Proposed Markdown')}</strong><pre>{latest.answer}</pre></div>
        </div>
        <div class="ai-actions">
          <button class="primary" onclick={() => insertReply(latest!.answer, true)}>{t('Replace selection')}</button>
          <button class="secondary" onclick={() => { reviewingReplacement = false; }}>{t('Keep original')}</button>
        </div>
      {/if}
      <label>{t('New note title')} <input bind:value={title} /></label>
      <div class="ai-actions">
        <button class="secondary" disabled={!title.trim()} onclick={() => saveNote(latest!.answer)}>{t('Save response as note')}</button>
        <button class="secondary" disabled={!title.trim()} onclick={() => saveNote(turns.map((turn) =>
          `## Question\n\n${turn.question}\n\n## Response\n\n${turn.answer}`).join('\n\n---\n\n'))}>{t('Save conversation as note')}</button>
      </div>
    </fieldset>
  {/if}
</div>

<style>
  .ai-panel { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; max-height: 73vh; max-height: 73dvh; overflow: auto; overflow-wrap: anywhere; padding: 2px; }
  @media (max-width: 600px) {
    .ai-panel :is(button, select, input:not([type="checkbox"])) { min-height: 44px; max-width: 100%; white-space: normal; }
    .ai-panel .ai-replacement { grid-template-columns: minmax(0, 1fr); }
  }
  fieldset { min-width: 0; display: grid; gap: .55rem; border: 1px solid var(--line); border-radius: .45rem; }
  legend { font-weight: 600; }
  label { display: grid; gap: .2rem; min-width: 0; }
  .ai-actions { display: flex; flex-wrap: wrap; align-items: center; gap: .45rem; }
  .ai-actions p { min-width: 0; overflow-wrap: anywhere; }
  .model-option { display: flex; flex-wrap: wrap; align-items: center; gap: .35rem; }
  .model-option select { width: auto; min-width: 0; }
  .ai-prompts, .ai-turn { display: grid; gap: .45rem; }
  .ai-prompts[hidden] { display: none; }
  .ai-prompts { padding-block: .45rem; }
  .ai-conversation { display: grid; gap: .75rem; max-height: 22rem; overflow: auto; }
  .ai-turn + .ai-turn { border-top: 1px solid var(--line); padding-top: .75rem; }
  .ai-edit { display: grid; gap: .3rem; }
  .ai-edit + .ai-edit { border-top: 1px solid var(--line); padding-top: .55rem; }
  .ai-replacement { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr)); gap: .55rem; }
  .ai-notes { display: grid; gap: .2rem; max-height: 9rem; overflow: auto; }
  .ai-notes label, .ai-checkbox { display: flex; gap: .35rem; align-items: baseline; overflow-wrap: anywhere; }
  .ai-notes input, .ai-checkbox input { width: auto; }
  .ai-citation { display: inline; padding: 0 .15em; color: var(--link); font: inherit; text-decoration: underline; }
  summary { cursor: pointer; overflow-wrap: anywhere; }
  pre { white-space: pre-wrap; overflow-wrap: anywhere; overflow: auto; max-height: 16rem; margin: 0; padding: .5rem; border: 1px solid var(--line); border-radius: .35rem; }
  p { margin: 0; }
</style>
