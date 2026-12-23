import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type {
  Checklist,
  ChecklistSummary,
  Entry,
  EntryUpdate,
  Layout,
  Section,
} from '@webcheck/shared'
import { toast } from 'sonner'
import { api, errorMessage } from '../api.ts'

const OVERVIEW_KEY = ['checklists']
const checklistKey = (id: string) => ['checklist', id]

export const useChecklists = () =>
  useQuery({
    queryKey: OVERVIEW_KEY,
    queryFn: () => api.get<ChecklistSummary[]>('/checklists'),
  })

export const useChecklist = (id: string) =>
  useQuery({
    queryKey: checklistKey(id),
    queryFn: () => api.get<Checklist>(`/checklists/${id}`),
  })

export const useCreateChecklist = () => {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (title: string) => api.post<Checklist>('/checklists', { title }),
    onSuccess: (list) => {
      client.setQueryData(checklistKey(list.id), list)
      return client.invalidateQueries({ queryKey: OVERVIEW_KEY })
    },
    onError: (error) => void toast.error(errorMessage(error)),
  })
}

export const useDeleteChecklist = (id: string) => {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => api.delete<void>(`/checklists/${id}`),
    onSuccess: () => {
      client.setQueryData<ChecklistSummary[]>(OVERVIEW_KEY, (lists) =>
        lists?.filter((list) => list.id !== id),
      )
      client.removeQueries({ queryKey: checklistKey(id) })
    },
    onError: (error) => void toast.error(errorMessage(error)),
  })
}

/* ---------- Edits to one list ---------- */

/**
 * The server-confirmed copy of each list that has edits in flight. Failed edits
 * roll back to it, which stays right when several edits overlap.
 */
const confirmed = new Map<string, Checklist>()

type EditOptions<V, R> = {
  request: (variables: V) => Promise<R>
  /** Applied before the request is sent, and again to the confirmed copy after. */
  optimistic?: (list: Checklist, variables: V) => Checklist
  /** For edits that need the server's answer, such as a new row's ID. */
  onResult?: (list: Checklist, variables: V, result: R) => Checklist
}

/** Runs edits to a list one at a time, in order, showing optimistic ones at once. */
const useEdit = <V, R = void>(id: string, { request, optimistic, onResult }: EditOptions<V, R>) => {
  const client = useQueryClient()
  const key = checklistKey(id)
  const update = (change: (list: Checklist) => Checklist) =>
    client.setQueryData<Checklist>(key, (list) => list && change(list))

  return useMutation({
    mutationKey: key,
    scope: { id: key.join(':') },
    mutationFn: request,
    onMutate: async (variables) => {
      await client.cancelQueries({ queryKey: key })
      const current = client.getQueryData<Checklist>(key)
      if (current && !confirmed.has(id)) confirmed.set(id, current)
      if (optimistic) update((list) => optimistic(list, variables))
    },
    onSuccess: (result, variables) => {
      const base = confirmed.get(id)
      if (optimistic && base) confirmed.set(id, optimistic(base, variables))
      if (onResult) {
        if (base) confirmed.set(id, onResult(base, variables, result))
        update((list) => onResult(list, variables, result))
      }
    },
    onError: (error) => {
      const base = confirmed.get(id)
      if (base) client.setQueryData(key, base)
      toast.error(errorMessage(error))
    },
    onSettled: () => {
      // Refetching while other edits are pending would briefly undo them.
      if (client.isMutating({ mutationKey: key }) > 1) return
      confirmed.delete(id)
      void client.invalidateQueries({ queryKey: key })
      void client.invalidateQueries({ queryKey: OVERVIEW_KEY })
    },
  })
}

const mapSections = (list: Checklist, change: (section: Section) => Section): Checklist => ({
  ...list,
  sections: list.sections.map(change),
})

const mapEntries = (list: Checklist, change: (entry: Entry) => Entry) =>
  mapSections(list, (section) => ({ ...section, entries: section.entries.map(change) }))

export const applyLayout = (list: Checklist, layout: Layout): Checklist => {
  const sections = new Map(list.sections.map((section) => [section.id, section]))
  const entries = new Map(
    list.sections.flatMap((section) => section.entries).map((entry) => [entry.id, entry]),
  )
  return {
    ...list,
    sections: layout.sections.flatMap(({ id, entryIds }) => {
      const section = sections.get(id)
      return section
        ? [{ ...section, entries: entryIds.flatMap((entryId) => entries.get(entryId) ?? []) }]
        : []
    }),
  }
}

export const useChecklistEdits = (id: string) => ({
  rename: useEdit(id, {
    request: (title: string) => api.patch<void>(`/checklists/${id}`, { title }),
    optimistic: (list, title) => ({ ...list, title }),
  }),
  reset: useEdit(id, {
    request: (_: void) => api.post<void>(`/checklists/${id}/reset`),
    optimistic: (list) => mapEntries(list, (entry) => ({ ...entry, checked: false })),
  }),
  setLayout: useEdit(id, {
    request: (layout: Layout) => api.put<void>(`/checklists/${id}/layout`, layout),
    optimistic: applyLayout,
  }),
  addSection: useEdit(id, {
    request: (title: string) => api.post<Section>(`/checklists/${id}/sections`, { title }),
    onResult: (list, _title, section) => ({ ...list, sections: [...list.sections, section] }),
  }),
  renameSection: useEdit(id, {
    request: ({ sectionId, title }: { sectionId: string; title: string }) =>
      api.patch<void>(`/sections/${sectionId}`, { title }),
    optimistic: (list, { sectionId, title }) =>
      mapSections(list, (section) => (section.id === sectionId ? { ...section, title } : section)),
  }),
  removeSection: useEdit(id, {
    request: (sectionId: string) => api.delete<void>(`/sections/${sectionId}`),
    optimistic: (list, sectionId) => ({
      ...list,
      sections: list.sections.filter((section) => section.id !== sectionId),
    }),
  }),
  addEntry: useEdit(id, {
    request: ({ sectionId, text }: { sectionId: string; text: string }) =>
      api.post<Entry>(`/sections/${sectionId}/entries`, { text }),
    onResult: (list, { sectionId }, entry) =>
      mapSections(list, (section) =>
        section.id === sectionId ? { ...section, entries: [...section.entries, entry] } : section,
      ),
  }),
  updateEntry: useEdit(id, {
    request: ({ entryId, changes }: { entryId: string; changes: EntryUpdate }) =>
      api.patch<void>(`/entries/${entryId}`, changes),
    optimistic: (list, { entryId, changes }) =>
      mapEntries(list, (entry) => (entry.id === entryId ? { ...entry, ...changes } : entry)),
  }),
  removeEntry: useEdit(id, {
    request: (entryId: string) => api.delete<void>(`/entries/${entryId}`),
    optimistic: (list, entryId) =>
      mapSections(list, (section) => ({
        ...section,
        entries: section.entries.filter((entry) => entry.id !== entryId),
      })),
  }),
})
