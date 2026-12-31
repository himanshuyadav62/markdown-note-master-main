import { useEffect, useCallback, useRef, useState } from 'react';
import { useAuth } from '@/providers/AuthProvider';
import { supabase } from '@/lib/supabaseClient';
import { Attachment, Note, Todo, TodoGroup, Workflow } from '@/lib/types';
import { toast } from 'sonner';

type DataMode = 'local' | 'remote';

interface UseNotesResult {
  notes: Note[];
  setNotes: (notes: Note[] | ((prev: Note[]) => Note[])) => Promise<void>;
  dataMode: DataMode;
  isLoading: boolean;
  refetch: () => Promise<void>;
}

export function useNotes(): UseNotesResult {
  const { user } = useAuth();
  const [notes, setNotesState] = useState<Note[]>([]);
  const notesRef = useRef<Note[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const loadedSourceRef = useRef<string | null>(null);

  const dataMode: DataMode = user ? 'remote' : 'local';

  // Load notes from localStorage
  const loadLocalNotes = useCallback(async () => {
    setIsLoading(true);
    try {
      const stored = localStorage.getItem('notes');
      const parsed: Note[] = stored ? JSON.parse(stored) : [];
      notesRef.current = parsed;
      setNotesState(parsed);
    } catch (error) {
      console.error('Failed to load local notes:', error);
      notesRef.current = [];
      setNotesState([]);
    }
    setIsLoading(false);
  }, []);

  // Load notes from Supabase
  const loadRemoteNotes = useCallback(async () => {
    if (!user) return;
    setIsLoading(true);
    try {
      const { data, error } = await supabase
        .from('notes')
        .select('*')
        .eq('user_id', user.id)
        .order('updated_at', { ascending: false });

      if (error) throw error;

      const noteRows = data || [];
      const noteIds = noteRows.map((note: any) => note.id);
      const attachmentsByNoteId = new Map<string, Attachment[]>();

      if (noteIds.length > 0) {
        const { data: attachmentData, error: attachmentsError } = await supabase
          .from('attachments')
          .select('id,note_id,name,size,type,data,uploaded_at')
          .in('note_id', noteIds);

        if (attachmentsError) throw attachmentsError;

        (attachmentData || []).forEach((att: any) => {
          const existing = attachmentsByNoteId.get(att.note_id) || [];
          existing.push({
            id: att.id,
            name: att.name,
            size: att.size,
            type: att.type,
            data: att.data,
            uploadedAt: new Date(att.uploaded_at).getTime(),
          });
          attachmentsByNoteId.set(att.note_id, existing);
        });
      }

      const loadedNotes: Note[] = noteRows.map((note: any) => ({
        id: note.id,
        title: note.title,
        content: note.content,
        createdAt: new Date(note.created_at).getTime(),
        updatedAt: new Date(note.updated_at).getTime(),
        deletedAt: note.deleted_at ? new Date(note.deleted_at).getTime() : undefined,
        attachments: attachmentsByNoteId.get(note.id) || [],
      }));

      notesRef.current = loadedNotes;
      setNotesState(loadedNotes);
    } catch (error) {
      console.error('Failed to load remote notes:', error);
      toast.error('Failed to load notes from Supabase');
    } finally {
      setIsLoading(false);
    }
  }, [user]);

  // Load notes on mount and whenever the active data source (user / local) changes
  useEffect(() => {
    const sourceKey = user?.id ?? 'local';
    if (loadedSourceRef.current === sourceKey) return;
    loadedSourceRef.current = sourceKey;

    if (dataMode === 'local') {
      loadLocalNotes();
    } else {
      loadRemoteNotes();
    }
  }, [user?.id, dataMode, loadLocalNotes, loadRemoteNotes]);

  const saveLocalNotes = useCallback(
    async (notesToSave: Note[]): Promise<void> => {
      try {
        localStorage.setItem('notes', JSON.stringify(notesToSave));
      } catch (error) {
        console.error('Failed to save local notes:', error);
        toast.error('Failed to save notes');
      }
    },
    []
  );

  const upsertNotes = useCallback(
    async (changedNotes: Note[]): Promise<void> => {
      if (changedNotes.length === 0 || !user) return;
      const { error } = await supabase.from('notes').upsert(
        changedNotes.map(note => ({
          id: note.id,
          user_id: user.id,
          title: note.title,
          content: note.content,
          deleted_at: note.deletedAt
            ? new Date(note.deletedAt).toISOString()
            : null,
        }))
      );
      if (error) throw error;
    },
    [user]
  );

  const syncNoteAttachments = useCallback(
    async (prevNotes: Note[], nextNotes: Note[]): Promise<void> => {
      if (!user) return;

      const prevById = new Map(prevNotes.map(n => [n.id, n]));
      const attachmentsToInsert: Array<{
        id: string;
        note_id: string;
        name: string;
        size: number;
        type: string;
        data: string;
        uploaded_at: string;
      }> = [];
      const attachmentIdsToDelete: string[] = [];

      for (const nextNote of nextNotes) {
        const prevAttachments = prevById.get(nextNote.id)?.attachments || [];
        const nextAttachments = nextNote.attachments || [];
        const prevAttIds = new Set(prevAttachments.map(a => a.id));
        const nextAttIds = new Set(nextAttachments.map(a => a.id));

        for (const att of nextAttachments) {
          if (!prevAttIds.has(att.id)) {
            attachmentsToInsert.push({
              id: att.id,
              note_id: nextNote.id,
              name: att.name,
              size: att.size,
              type: att.type,
              data: att.data,
              uploaded_at: new Date(att.uploadedAt).toISOString(),
            });
          }
        }

        for (const att of prevAttachments) {
          if (!nextAttIds.has(att.id)) {
            attachmentIdsToDelete.push(att.id);
          }
        }
      }

      if (attachmentsToInsert.length > 0) {
        const { error: insertError } = await supabase
          .from('attachments')
          .insert(attachmentsToInsert);
        if (insertError) throw insertError;
      }

      if (attachmentIdsToDelete.length > 0) {
        const { error: deleteError } = await supabase
          .from('attachments')
          .delete()
          .in('id', attachmentIdsToDelete);
        if (deleteError) throw deleteError;
      }
    },
    [user]
  );

  const deleteNotes = useCallback(
    async (deletedNoteIds: string[]): Promise<void> => {
      if (deletedNoteIds.length === 0 || !user) return;
      const { error } = await supabase
        .from('notes')
        .delete()
        .in('id', deletedNoteIds)
        .eq('user_id', user.id);
      if (error) throw error;
    },
    [user]
  );

  const saveRemoteNotes = useCallback(
    async (prevNotes: Note[], nextNotes: Note[]): Promise<void> => {
      if (!user) return;
      try {
        const prevById = new Map(prevNotes.map(n => [n.id, n]));
        const changedNotes = nextNotes.filter(nextNote => {
          const prevNote = prevById.get(nextNote.id);
          return !prevNote || 
                 prevNote.title !== nextNote.title || 
                 prevNote.content !== nextNote.content ||
                 prevNote.deletedAt !== nextNote.deletedAt;
        });

        const nextNoteIds = new Set(nextNotes.map(n => n.id));
        const deletedNoteIds = prevNotes
          .filter(prevNote => !nextNoteIds.has(prevNote.id))
          .map(note => note.id);

        await upsertNotes(changedNotes);
        await syncNoteAttachments(prevNotes, nextNotes);
        await deleteNotes(deletedNoteIds);
      } catch (error) {
        console.error('Failed to save remote notes:', error);
        toast.error('Failed to save notes to Supabase');
        throw error;
      }
    },
    [user, upsertNotes, syncNoteAttachments, deleteNotes]
  );

  // Save notes
  const setNotes = useCallback(
    async (
      notesOrUpdater: Note[] | ((prev: Note[]) => Note[])
    ): Promise<void> => {
      const prevNotes = notesRef.current;
      const nextNotes =
        typeof notesOrUpdater === 'function'
          ? notesOrUpdater(prevNotes)
          : notesOrUpdater;

      notesRef.current = nextNotes;
      setNotesState(nextNotes);

      if (dataMode === 'local') {
        await saveLocalNotes(nextNotes);
      } else {
        await saveRemoteNotes(prevNotes, nextNotes);
      }
    },
    [dataMode, saveLocalNotes, saveRemoteNotes]
  );

  const refetch = useCallback(
    () => dataMode === 'local' ? loadLocalNotes() : loadRemoteNotes(),
    [dataMode, loadLocalNotes, loadRemoteNotes]
  );

  return {
    notes,
    setNotes,
    dataMode,
    isLoading,
    refetch,
  };
}

interface UseTodosResult {
  todos: Todo[];
  setTodos: (todos: Todo[] | ((prev: Todo[]) => Todo[])) => Promise<void>;
  dataMode: DataMode;
  isLoading: boolean;
  refetch: () => Promise<void>;
}

export function useTodos(): UseTodosResult {
  const { user } = useAuth();
  const [todos, setTodosState] = useState<Todo[]>([]);
  const todosRef = useRef<Todo[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const loadedSourceRef = useRef<string | null>(null);

  const dataMode: DataMode = user ? 'remote' : 'local';

  // Load todos from localStorage
  const loadLocalTodos = useCallback(async () => {
    setIsLoading(true);
    try {
      const stored = localStorage.getItem('todos');
      const parsed: Todo[] = stored ? JSON.parse(stored) : [];
      todosRef.current = parsed;
      setTodosState(parsed);
    } catch (error) {
      console.error('Failed to load local todos:', error);
      todosRef.current = [];
      setTodosState([]);
    }
    setIsLoading(false);
  }, []);

  // Load todos from Supabase
  const loadRemoteTodos = useCallback(async () => {
    if (!user) return;
    setIsLoading(true);
    try {
      const { data, error } = await supabase
        .from('todos')
        .select('*')
        .eq('user_id', user.id)
        .order('updated_at', { ascending: false });

      if (error) throw error;

      const todoRows = data || [];
      const todoIds = todoRows.map((todo: any) => todo.id);
      const linksByTodoId = new Map<string, string[]>();

      if (todoIds.length > 0) {
        const { data: linkData, error: linksError } = await supabase
          .from('todo_note_links')
          .select('todo_id,note_id')
          .in('todo_id', todoIds);

        if (linksError) throw linksError;

        (linkData || []).forEach((link: any) => {
          const existingNoteIds = linksByTodoId.get(link.todo_id) || [];
          linksByTodoId.set(link.todo_id, [...existingNoteIds, link.note_id]);
        });
      }

      const loadedTodos: Todo[] = todoRows.map((todo: any) => ({
        id: todo.id,
        title: todo.title,
        completed: todo.completed,
        createdAt: new Date(todo.created_at).getTime(),
        updatedAt: new Date(todo.updated_at).getTime(),
        deletedAt: todo.deleted_at
          ? new Date(todo.deleted_at).getTime()
          : undefined,
        linkedNoteIds: linksByTodoId.get(todo.id) || [],
        groupIds: todo.group_ids || [],
        tags: todo.tags || [],
        dueDate: todo.due_date
          ? new Date(todo.due_date).getTime()
          : undefined,
      }));

      todosRef.current = loadedTodos;
      setTodosState(loadedTodos);
    } catch (error) {
      console.error('Failed to load remote todos:', error);
      toast.error('Failed to load todos from Supabase');
    } finally {
      setIsLoading(false);
    }
  }, [user]);

  // Load todos on mount and whenever the active data source changes
  useEffect(() => {
    const sourceKey = user?.id ?? 'local';
    if (loadedSourceRef.current === sourceKey) return;
    loadedSourceRef.current = sourceKey;

    if (dataMode === 'local') {
      loadLocalTodos();
    } else {
      loadRemoteTodos();
    }
  }, [user?.id, dataMode, loadLocalTodos, loadRemoteTodos]);

  const saveLocalTodos = useCallback(
    async (todosToSave: Todo[]): Promise<void> => {
      try {
        localStorage.setItem('todos', JSON.stringify(todosToSave));
      } catch (error) {
        console.error('Failed to save local todos:', error);
        toast.error('Failed to save todos');
      }
    },
    []
  );

  const areStringArraysEqual = (first: string[] = [], second: string[] = []) => {
    if (first.length !== second.length) return false;
    return first.every((value, index) => value === second[index]);
  };

  const isTodoChanged = (prevTodo: Todo, nextTodo: Todo) => (
    prevTodo.title !== nextTodo.title ||
    prevTodo.completed !== nextTodo.completed ||
    prevTodo.createdAt !== nextTodo.createdAt ||
    prevTodo.updatedAt !== nextTodo.updatedAt ||
    prevTodo.deletedAt !== nextTodo.deletedAt ||
    !areStringArraysEqual(prevTodo.linkedNoteIds, nextTodo.linkedNoteIds) ||
    !areStringArraysEqual(prevTodo.groupIds, nextTodo.groupIds) ||
    !areStringArraysEqual(prevTodo.tags, nextTodo.tags) ||
    prevTodo.dueDate !== nextTodo.dueDate
  );

  const syncTodoNoteLinks = useCallback(
    async (changedTodos: Todo[]): Promise<void> => {
      if (changedTodos.length === 0 || !user) return;

      const changedTodoIds = changedTodos.map(todo => todo.id);

      const { error: deleteError } = await supabase
        .from('todo_note_links')
        .delete()
        .in('todo_id', changedTodoIds);

      if (deleteError) throw deleteError;

      const linksToInsert = changedTodos.flatMap(todo =>
        (todo.linkedNoteIds || []).map(noteId => ({
          todo_id: todo.id,
          note_id: noteId,
        }))
      );

      if (linksToInsert.length > 0) {
        const { error: insertError } = await supabase
          .from('todo_note_links')
          .insert(linksToInsert);

        if (insertError) throw insertError;
      }
    },
    [user]
  );

  const upsertTodos = useCallback(
    async (changedTodos: Todo[]): Promise<void> => {
      if (changedTodos.length === 0 || !user) return;

      const { error } = await supabase.from('todos').upsert(
        changedTodos.map(todo => ({
          id: todo.id,
          user_id: user.id,
          title: todo.title,
          completed: todo.completed,
          deleted_at: todo.deletedAt
            ? new Date(todo.deletedAt).toISOString()
            : null,
          group_ids: todo.groupIds || [],
          tags: todo.tags || [],
          due_date: todo.dueDate
            ? new Date(todo.dueDate).toISOString()
            : null,
        }))
      );

      if (error) throw error;
    },
    [user]
  );

  const deleteTodos = useCallback(
    async (deletedTodoIds: string[]): Promise<void> => {
      if (deletedTodoIds.length === 0 || !user) return;

      const { error } = await supabase
        .from('todos')
        .delete()
        .in('id', deletedTodoIds)
        .eq('user_id', user.id);

      if (error) throw error;
    },
    [user]
  );

  const saveRemoteTodos = useCallback(
    async (prevTodos: Todo[], nextTodos: Todo[]): Promise<void> => {
      if (!user) return;

      try {
        const previousTodosById = new Map(prevTodos.map(todo => [todo.id, todo]));
        const nextTodoIds = new Set(nextTodos.map(todo => todo.id));

        const changedTodos = nextTodos.filter(nextTodo => {
          const prevTodo = previousTodosById.get(nextTodo.id);
          return !prevTodo || isTodoChanged(prevTodo, nextTodo);
        });

        const deletedTodoIds = prevTodos
          .filter(prevTodo => !nextTodoIds.has(prevTodo.id))
          .map(todo => todo.id);

        await upsertTodos(changedTodos);
        await syncTodoNoteLinks(changedTodos);
        await deleteTodos(deletedTodoIds);
      } catch (error) {
        console.error('Failed to save remote todos:', error);
        toast.error('Failed to save todos to Supabase');
      }
    },
    [user, upsertTodos, syncTodoNoteLinks, deleteTodos]
  );

  // Save todos
  const setTodos = useCallback(
    async (
      todosOrUpdater: Todo[] | ((prev: Todo[]) => Todo[])
    ): Promise<void> => {
      const prevTodosSnapshot = todosRef.current;
      const nextTodosSnapshot =
        typeof todosOrUpdater === 'function'
          ? todosOrUpdater(prevTodosSnapshot)
          : todosOrUpdater;

      todosRef.current = nextTodosSnapshot;
      setTodosState(nextTodosSnapshot);

      if (dataMode === 'local') {
        await saveLocalTodos(nextTodosSnapshot);
        return;
      }

      await saveRemoteTodos(prevTodosSnapshot, nextTodosSnapshot);
    },
    [dataMode, saveLocalTodos, saveRemoteTodos]
  );

  const refetch = useCallback(
    () => dataMode === 'local' ? loadLocalTodos() : loadRemoteTodos(),
    [dataMode, loadLocalTodos, loadRemoteTodos]
  );

  return {
    todos,
    setTodos,
    dataMode,
    isLoading,
    refetch,
  };
}

interface UseTodoGroupsResult {
  groups: TodoGroup[];
  setGroups: (groups: TodoGroup[] | ((prev: TodoGroup[]) => TodoGroup[])) => Promise<void>;
  dataMode: DataMode;
  isLoading: boolean;
  refetch: () => Promise<void>;
}

export function useTodoGroups(): UseTodoGroupsResult {
  const { user } = useAuth();
  const [groups, setGroupsState] = useState<TodoGroup[]>([]);
  const groupsRef = useRef<TodoGroup[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const loadedSourceRef = useRef<string | null>(null);

  const dataMode: DataMode = user ? 'remote' : 'local';

  const loadLocalGroups = useCallback(async () => {
    setIsLoading(true);
    try {
      const stored = localStorage.getItem('todo-groups');
      const parsed: TodoGroup[] = stored ? JSON.parse(stored) : [];
      groupsRef.current = parsed;
      setGroupsState(parsed);
    } catch (error) {
      console.error('Failed to load local todo groups:', error);
      groupsRef.current = [];
      setGroupsState([]);
    }
    setIsLoading(false);
  }, []);

  const loadRemoteGroups = useCallback(async () => {
    if (!user) return;
    setIsLoading(true);
    try {
      const { data, error } = await supabase
        .from('todo_groups')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false });

      if (error) throw error;
      const loadedGroups: TodoGroup[] = (data || []).map((g: any) => ({
        id: g.id,
        name: g.name,
        color: g.color,
        createdAt: new Date(g.created_at).getTime(),
        isDefault: !!g.is_default,
      }));
      groupsRef.current = loadedGroups;
      setGroupsState(loadedGroups);
    } catch (error) {
      console.error('Failed to load remote todo groups:', error);
      toast.error('Failed to load groups from Supabase');
    } finally {
      setIsLoading(false);
    }
  }, [user]);

  useEffect(() => {
    const sourceKey = user?.id ?? 'local';
    if (loadedSourceRef.current === sourceKey) return;
    loadedSourceRef.current = sourceKey;

    if (dataMode === 'local') {
      loadLocalGroups();
    } else {
      loadRemoteGroups();
    }
  }, [user?.id, dataMode, loadLocalGroups, loadRemoteGroups]);

  const setGroups = useCallback(
    async (
      groupsOrUpdater: TodoGroup[] | ((prev: TodoGroup[]) => TodoGroup[])
    ): Promise<void> => {
      const prevGroups = groupsRef.current;
      const nextGroups =
        typeof groupsOrUpdater === 'function'
          ? (groupsOrUpdater as (prev: TodoGroup[]) => TodoGroup[])(prevGroups)
          : groupsOrUpdater;

      groupsRef.current = nextGroups;
      setGroupsState(nextGroups);

      if (dataMode === 'local') {
        try {
          localStorage.setItem('todo-groups', JSON.stringify(nextGroups));
        } catch (error) {
          console.error('Failed to save local todo groups:', error);
          toast.error('Failed to save groups');
        }
      } else if (dataMode === 'remote' && user) {
        try {
          const prevById = new Map(prevGroups.map(g => [g.id, g]));
          const nextIds = new Set(nextGroups.map(g => g.id));

          const changedGroups = nextGroups.filter(nextGroup => {
            const prevGroup = prevById.get(nextGroup.id);
            return (
              !prevGroup ||
              prevGroup.name !== nextGroup.name ||
              prevGroup.color !== nextGroup.color ||
              !!prevGroup.isDefault !== !!nextGroup.isDefault
            );
          });

          const deletedGroupIds = prevGroups
            .filter(prevGroup => !nextIds.has(prevGroup.id))
            .map(g => g.id);

          if (changedGroups.length > 0) {
            const { error } = await supabase.from('todo_groups').upsert(
              changedGroups.map(group => ({
                id: group.id,
                user_id: user.id,
                name: group.name,
                color: group.color,
                created_at: new Date(group.createdAt).toISOString(),
                is_default: !!group.isDefault,
              }))
            );
            if (error) throw error;
          }

          if (deletedGroupIds.length > 0) {
            const { error } = await supabase
              .from('todo_groups')
              .delete()
              .in('id', deletedGroupIds)
              .eq('user_id', user.id);
            if (error) throw error;
          }
        } catch (error) {
          console.error('Failed to save remote todo groups:', error);
          toast.error('Failed to save groups to Supabase');
        }
      }
    },
    [dataMode, user]
  );

  const refetch = useCallback(
    () => (dataMode === 'local' ? loadLocalGroups() : loadRemoteGroups()),
    [dataMode, loadLocalGroups, loadRemoteGroups]
  );

  return { groups, setGroups, dataMode, isLoading, refetch };
}

interface UseWorkflowsResult {
  workflows: Workflow[];
  setWorkflows: (workflows: Workflow[] | ((prev: Workflow[]) => Workflow[])) => Promise<void>;
  deleteWorkflow: (id: string) => Promise<void>;
  dataMode: DataMode;
  isLoading: boolean;
  refetch: () => Promise<void>;
}

export function useWorkflows(): UseWorkflowsResult {
  const { user } = useAuth();
  const [workflows, setWorkflowsState] = useState<Workflow[]>([]);
  const workflowsRef = useRef<Workflow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const loadedSourceRef = useRef<string | null>(null);

  const dataMode: DataMode = user ? 'remote' : 'local';

  // Load workflows from localStorage
  const loadLocalWorkflows = useCallback(async () => {
    setIsLoading(true);
    try {
      const stored = localStorage.getItem('workflows-list');
      const summaries = stored ? JSON.parse(stored) : [];
      
      // Load full workflow data for each summary
      const fullWorkflows: Workflow[] = summaries.map((summary: any) => {
        const workflowData = localStorage.getItem(`workflow:${summary.id}`);
        return {
          id: summary.id,
          name: summary.name,
          data: workflowData ? JSON.parse(workflowData) : null,
          createdAt: summary.createdAt || summary.updatedAt,
          updatedAt: summary.updatedAt,
          todos: summary.todos || [],
        };
      });
      
      workflowsRef.current = fullWorkflows;
      setWorkflowsState(fullWorkflows);
    } catch (error) {
      console.error('Failed to load local workflows:', error);
      workflowsRef.current = [];
      setWorkflowsState([]);
    }
    setIsLoading(false);
  }, []);

  // Load workflows from Supabase
  const loadRemoteWorkflows = useCallback(async () => {
    if (!user) return;
    setIsLoading(true);
    try {
      const { data, error } = await supabase
        .from('workflows')
        .select('*')
        .is('deleted_at', null)
        .eq('user_id', user.id)
        .order('updated_at', { ascending: false });

      if (error) throw error;
      const loadedWorkflows: Workflow[] = (data || []).map((workflow: any) => ({
        id: workflow.id,
        name: workflow.name,
        data: workflow.data,
        createdAt: new Date(workflow.created_at).getTime(),
        updatedAt: new Date(workflow.updated_at).getTime(),
        deletedAt: workflow.deleted_at
          ? new Date(workflow.deleted_at).getTime()
          : undefined,
        todos: workflow.todos || [],
      }));
      workflowsRef.current = loadedWorkflows;
      setWorkflowsState(loadedWorkflows);
    } catch (error) {
      console.error('Failed to load remote workflows:', error);
      toast.error('Failed to load workflows from Supabase');
    } finally {
      setIsLoading(false);
    }
  }, [user]);

  // Load workflows on mount and whenever the active data source changes
  useEffect(() => {
    const sourceKey = user?.id ?? 'local';
    if (loadedSourceRef.current === sourceKey) return;
    loadedSourceRef.current = sourceKey;

    if (dataMode === 'local') {
      loadLocalWorkflows();
    } else {
      loadRemoteWorkflows();
    }
  }, [user?.id, dataMode, loadLocalWorkflows, loadRemoteWorkflows]);

  // Save local workflows
  const saveLocalWorkflows = useCallback(
    async (nextWorkflows: Workflow[]): Promise<void> => {
      try {
        const summaries = nextWorkflows.map(w => ({
          id: w.id,
          name: w.name,
          updatedAt: w.updatedAt,
          createdAt: w.createdAt,
          todos: w.todos || [],
        }));
        localStorage.setItem('workflows-list', JSON.stringify(summaries));
        
        nextWorkflows.forEach(workflow => {
          if (workflow.data) {
            localStorage.setItem(`workflow:${workflow.id}`, JSON.stringify(workflow.data));
          }
        });
      } catch (error) {
        console.error('Failed to save local workflows:', error);
        toast.error('Failed to save workflows');
      }
    },
    []
  );

  // Convert workflow to database format
  const workflowToDb = useCallback(
    (workflow: Workflow) => ({
      id: workflow.id,
      user_id: user?.id,
      name: workflow.name,
      data: workflow.data,
      created_at: new Date(workflow.createdAt).toISOString(),
      updated_at: new Date(workflow.updatedAt).toISOString(),
      deleted_at: workflow.deletedAt
        ? new Date(workflow.deletedAt).toISOString()
        : null,
      todos: workflow.todos || [],
    }),
    [user]
  );

  // Save remote workflows (only upsert changed workflows)
  const saveRemoteWorkflows = useCallback(
    async (prevWorkflows: Workflow[], nextWorkflows: Workflow[]): Promise<void> => {
      if (!user) return;
      try {
        const prevById = new Map(prevWorkflows.map(w => [w.id, w]));
        const changedWorkflows = nextWorkflows.filter(nextWorkflow => {
          const prevWorkflow = prevById.get(nextWorkflow.id);
          return (
            !prevWorkflow ||
            prevWorkflow.name !== nextWorkflow.name ||
            prevWorkflow.updatedAt !== nextWorkflow.updatedAt ||
            prevWorkflow.deletedAt !== nextWorkflow.deletedAt ||
            prevWorkflow.data !== nextWorkflow.data
          );
        });

        if (changedWorkflows.length === 0) return;

        const { error } = await supabase
          .from('workflows')
          .upsert(changedWorkflows.map(workflowToDb));
        if (error) throw error;
      } catch (error) {
        console.error('Failed to save remote workflows:', error);
        toast.error('Failed to save workflows to Supabase');
      }
    },
    [user, workflowToDb]
  );

  // Save workflows
  const setWorkflows = useCallback(
    async (
      workflowsOrUpdater: Workflow[] | ((prev: Workflow[]) => Workflow[])
    ): Promise<void> => {
      const prevWorkflows = workflowsRef.current;
      const nextWorkflows =
        typeof workflowsOrUpdater === 'function'
          ? workflowsOrUpdater(prevWorkflows)
          : workflowsOrUpdater;

      workflowsRef.current = nextWorkflows;
      setWorkflowsState(nextWorkflows);

      if (dataMode === 'local') {
        await saveLocalWorkflows(nextWorkflows);
      } else if (dataMode === 'remote') {
        await saveRemoteWorkflows(prevWorkflows, nextWorkflows);
      }
    },
    [dataMode, saveLocalWorkflows, saveRemoteWorkflows]
  );

  // Delete local workflow
  const deleteLocalWorkflow = useCallback(
    async (id: string): Promise<void> => {
      try {
        const summariesRaw = localStorage.getItem('workflows-list');
        const summaries = summariesRaw ? JSON.parse(summariesRaw) : [];
        const nextSummaries = (summaries || []).filter((s: any) => s.id !== id);
        localStorage.setItem('workflows-list', JSON.stringify(nextSummaries));
        localStorage.removeItem(`workflow:${id}`);
      } catch (error) {
        console.error('Failed to delete local workflow:', error);
        toast.error('Failed to delete workflow');
      }
    },
    []
  );

  // Delete remote workflow
  const deleteRemoteWorkflow = useCallback(
    async (id: string): Promise<void> => {
      if (!user) return;
      try {
        const { error } = await supabase
          .from('workflows')
          .delete()
          .eq('id', id)
          .eq('user_id', user.id);
        if (error) throw error;
      } catch (error) {
        console.error('Failed to delete remote workflow:', error);
        toast.error('Failed to delete workflow from Supabase');
        await loadRemoteWorkflows();
      }
    },
    [user, loadRemoteWorkflows]
  );

  // Delete workflow (hard delete remotely, remove locally)
  const deleteWorkflow = useCallback(
    async (id: string): Promise<void> => {
      const nextWorkflows = workflowsRef.current.filter((w) => w.id !== id);
      workflowsRef.current = nextWorkflows;
      setWorkflowsState(nextWorkflows);

      if (dataMode === 'local') {
        await deleteLocalWorkflow(id);
      } else if (dataMode === 'remote') {
        await deleteRemoteWorkflow(id);
      }
    },
    [dataMode, deleteLocalWorkflow, deleteRemoteWorkflow]
  );

  const refetch = useCallback(
    () => dataMode === 'local' ? loadLocalWorkflows() : loadRemoteWorkflows(),
    [dataMode, loadLocalWorkflows, loadRemoteWorkflows]
  );

  return {
    workflows,
    setWorkflows,
    deleteWorkflow,
    dataMode,
    isLoading,
    refetch,
  };
}
