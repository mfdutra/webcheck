import {
  closestCorners,
  DndContext,
  type DragEndEvent,
  type DragOverEvent,
  KeyboardSensor,
  PointerSensor,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import type { Checklist, Entry, Layout, Section } from '@webcheck/shared'
import { ArrowDown, ArrowUp, GripVertical, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { AddForm } from '../components/AddForm.tsx'
import { ConfirmButton } from '../components/ConfirmButton.tsx'
import { EditableText } from '../components/EditableText.tsx'
import { useOnline } from '../query.ts'
import { ChecklistLoader } from './ChecklistLoader.tsx'
import { applyLayout, useChecklistEdits, useDeleteChecklist } from './queries.ts'

type Edits = ReturnType<typeof useChecklistEdits>

const toLayout = (list: Checklist): Layout => ({
  sections: list.sections.map(({ id, entries }) => ({ id, entryIds: entries.map((e) => e.id) })),
})

/** The section with this ID, or the one holding the entry with this ID. */
const sectionOf = (layout: Layout, id: string) =>
  layout.sections.find((section) => section.id === id || section.entryIds.includes(id))

/** Moves an entry into another section, just before `overId` (or last). */
const moveAcross = (layout: Layout, entryId: string, overId: string): Layout => {
  const target = sectionOf(layout, overId)
  if (!target || target === sectionOf(layout, entryId)) return layout
  const index = target.entryIds.indexOf(overId)
  return {
    sections: layout.sections.map((section) =>
      section === target
        ? {
            ...section,
            entryIds: section.entryIds.toSpliced(index < 0 ? section.entryIds.length : index, 0, entryId),
          }
        : { ...section, entryIds: section.entryIds.filter((id) => id !== entryId) },
    ),
  }
}

/** Moves an entry to the place of `overId` within its own section. */
const moveWithin = (layout: Layout, entryId: string, overId: string): Layout => ({
  sections: layout.sections.map((section) => {
    const from = section.entryIds.indexOf(entryId)
    const to = section.entryIds.indexOf(overId)
    return from < 0 || to < 0
      ? section
      : { ...section, entryIds: arrayMove(section.entryIds, from, to) }
  }),
})

const EntryRow = ({ entry, edits, online }: { entry: Entry; edits: Edits; online: boolean }) => {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: entry.id, disabled: !online })
  return (
    <li
      ref={setNodeRef}
      className={`edit-entry ${isDragging ? 'dragging' : ''}`}
      style={{ transform: CSS.Translate.toString(transform), transition }}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        className="icon-button handle"
        {...attributes}
        {...listeners}
        aria-label={`Move ${entry.text}`}
        disabled={!online}
      >
        <GripVertical size={18} />
      </button>
      <EditableText
        value={entry.text}
        label="Entry"
        maxLength={1000}
        disabled={!online}
        onSave={(text) => edits.updateEntry.mutate({ entryId: entry.id, changes: { text } })}
      />
      <button
        type="button"
        className="icon-button"
        aria-label={`Delete ${entry.text}`}
        disabled={!online}
        onClick={() => edits.removeEntry.mutate(entry.id)}
      >
        <Trash2 size={18} />
      </button>
    </li>
  )
}

type SectionEditorProps = {
  section: Section
  edits: Edits
  online: boolean
  onMoveUp?: () => void
  onMoveDown?: () => void
}

const SectionEditor = ({ section, edits, online, onMoveUp, onMoveDown }: SectionEditorProps) => {
  const { setNodeRef } = useDroppable({ id: section.id })
  return (
    <section className="section panel" aria-label={section.title}>
      <header className="section-header">
        <EditableText
          className="heading"
          value={section.title}
          label="Section name"
          maxLength={200}
          disabled={!online}
          onSave={(title) => edits.renameSection.mutate({ sectionId: section.id, title })}
        />
        <button
          type="button"
          className="icon-button"
          aria-label={`Move ${section.title} up`}
          disabled={!online || !onMoveUp}
          onClick={onMoveUp}
        >
          <ArrowUp size={18} />
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label={`Move ${section.title} down`}
          disabled={!online || !onMoveDown}
          onClick={onMoveDown}
        >
          <ArrowDown size={18} />
        </button>
        <ConfirmButton
          className="icon-button"
          label={`Delete ${section.title}`}
          title={`Delete “${section.title}”?`}
          message="The section and all its entries will be deleted. This can’t be undone."
          action="Delete section"
          disabled={!online}
          onConfirm={() => edits.removeSection.mutate(section.id)}
        >
          <Trash2 size={18} />
        </ConfirmButton>
      </header>
      <SortableContext
        items={section.entries.map((entry) => entry.id)}
        strategy={verticalListSortingStrategy}
      >
        <ul className="edit-entries" ref={setNodeRef}>
          {section.entries.map((entry) => (
            <EntryRow key={entry.id} entry={entry} edits={edits} online={online} />
          ))}
        </ul>
      </SortableContext>
      <AddForm
        placeholder={`Add an entry to ${section.title}`}
        action="Add"
        maxLength={1000}
        disabled={!online}
        onAdd={(text) => edits.addEntry.mutateAsync({ sectionId: section.id, text })}
      />
    </section>
  )
}

const ChecklistEditor = ({ list }: { list: Checklist }) => {
  const online = useOnline()
  const navigate = useNavigate()
  const edits = useChecklistEdits(list.id)
  const remove = useDeleteChecklist(list.id)
  /** The arrangement while an entry is dragged and until the server has it; null otherwise. */
  const [dragged, setDragged] = useState<Layout | null>(null)
  const shown = dragged ? applyLayout(list, dragged) : list

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const commit = (next: Layout) => {
    setDragged(next)
    edits.setLayout.mutate(next, {
      // Unless another drag has started in the meantime.
      onSettled: () => setDragged((current) => (current === next ? null : current)),
    })
  }

  const handleDragOver = ({ active, over }: DragOverEvent) => {
    if (over) {
      setDragged((layout) => layout && moveAcross(layout, String(active.id), String(over.id)))
    }
  }

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    const next = dragged && over && moveWithin(dragged, String(active.id), String(over.id))
    if (next && JSON.stringify(next) !== JSON.stringify(toLayout(list))) commit(next)
    else setDragged(null)
  }

  const moveSection = (from: number, to: number) => () =>
    commit({ sections: arrayMove(toLayout(shown).sections, from, to) })

  return (
    <div className="page narrow">
      <div className="title-row">
        <EditableText
          className="title"
          value={list.title}
          label="List name"
          maxLength={200}
          disabled={!online}
          onSave={(title) => edits.rename.mutate(title)}
        />
        <Link to={`/lists/${list.id}`} className="button primary">
          Done
        </Link>
      </div>

      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={() => setDragged(toLayout(shown))}
        onDragOver={handleDragOver}
        onDragEnd={handleDragEnd}
        onDragCancel={() => setDragged(null)}
      >
        {shown.sections.map((section, index) => (
          <SectionEditor
            key={section.id}
            section={section}
            edits={edits}
            online={online}
            onMoveUp={index > 0 ? moveSection(index, index - 1) : undefined}
            onMoveDown={
              index < shown.sections.length - 1 ? moveSection(index, index + 1) : undefined
            }
          />
        ))}
      </DndContext>

      <AddForm
        placeholder="New section name"
        action="Add section"
        maxLength={200}
        disabled={!online}
        autoFocus={list.sections.length === 0}
        onAdd={(title) => edits.addSection.mutateAsync(title)}
      />

      <ConfirmButton
        className="button quiet-danger"
        title={`Delete “${list.title}”?`}
        message="The list, its sections and all entries will be deleted. This can’t be undone."
        action="Delete list"
        disabled={!online || remove.isPending}
        onConfirm={() =>
          remove.mutate(undefined, { onSuccess: () => void navigate('/', { replace: true }) })
        }
      >
        <Trash2 size={18} aria-hidden /> Delete list
      </ConfirmButton>
    </div>
  )
}

export const EditPage = () => {
  const { id } = useParams()
  return <ChecklistLoader id={id!}>{(list) => <ChecklistEditor list={list} />}</ChecklistLoader>
}
