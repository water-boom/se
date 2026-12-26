import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Editor } from '@tiptap/react';
import { buildSlashCommands, flattenSlashCommands } from '../slashCommands';
import type { SlashAnchor, SlashCommandItem } from '../SlashMenu';

export interface UseEditorSlashMenuParams {
  editor: Editor | null;
  openAttachmentPicker: () => void;
}

export function useEditorSlashMenu({ editor, openAttachmentPicker }: UseEditorSlashMenuParams) {
  const [showSlashMenu, setShowSlashMenu] = useState(false);
  const [slashMenuPos, setSlashMenuPos] = useState<SlashAnchor | null>(null);
  const [manualInsertPos, setManualInsertPos] = useState<number | null>(null);
  const [tablePickerOnly, setTablePickerOnly] = useState(false);
  const [slashQuery, setSlashQuery] = useState('');
  const [slashStartPos, setSlashStartPos] = useState<number | null>(null);
  const [selectedSlashIndex, setSelectedSlashIndex] = useState(0);
  const [subSlashIndex, setSubSlashIndex] = useState<number | null>(null);

  const showSlashMenuRef = useRef(showSlashMenu);
  showSlashMenuRef.current = showSlashMenu;
  const filteredSlashCommandsRef = useRef<SlashCommandItem[]>([]);
  const selectedSlashIndexRef = useRef(selectedSlashIndex);
  selectedSlashIndexRef.current = selectedSlashIndex;
  const subSlashIndexRef = useRef(subSlashIndex);
  subSlashIndexRef.current = subSlashIndex;
  const executeSlashCommandRef = useRef<((action: () => void) => void) | null>(null);

  const dismissSlashMenu = useCallback(() => {
    setShowSlashMenu(false);
    setSlashQuery('');
    setSlashStartPos(null);
    setManualInsertPos(null);
    setTablePickerOnly(false);
    setSubSlashIndex(null);
  }, []);

  const slashCommands: SlashCommandItem[] = useMemo(
    () => buildSlashCommands(editor, openAttachmentPicker),
    [editor, openAttachmentPicker],
  );

  const flattenedSlashCommands: SlashCommandItem[] = useMemo(
    () => flattenSlashCommands(slashCommands),
    [slashCommands],
  );

  const filteredSlashCommands: SlashCommandItem[] = useMemo(() => {
    if (!slashQuery.trim()) return slashCommands;
    const q = slashQuery.toLowerCase().trim();
    return flattenedSlashCommands.filter(
      (cmd) =>
        cmd.label.toLowerCase().includes(q) ||
        cmd.id.toLowerCase().includes(q) ||
        cmd.keywords.some((k) => k.toLowerCase().includes(q)),
    );
  }, [slashCommands, flattenedSlashCommands, slashQuery]);

  filteredSlashCommandsRef.current = filteredSlashCommands;

  useEffect(() => {
    setSelectedSlashIndex(0);
    setSubSlashIndex(null);
  }, [slashQuery, showSlashMenu, filteredSlashCommands.length]);

  const openInsertMenu = useCallback(
    (anchor: SlashAnchor, insertPos: number | null, onlyTable = false) => {
      setSlashStartPos(null);
      setManualInsertPos(insertPos);
      setTablePickerOnly(onlyTable);
      setSlashQuery('');
      setSelectedSlashIndex(0);
      setSubSlashIndex(null);
      setSlashMenuPos(anchor);
      setShowSlashMenu(true);
    },
    [],
  );

  const executeSlashCommand = useCallback(
    (action: () => void) => {
      if (!editor?.isEditable) return;
      const { from } = editor.state.selection;
      if (slashStartPos !== null && slashStartPos < from) {
        editor.commands.deleteRange({ from: slashStartPos, to: from });
      } else if (manualInsertPos !== null) {
        const pos = Math.min(manualInsertPos, editor.state.doc.content.size);
        editor.chain().insertContentAt(pos, { type: 'paragraph' }).setTextSelection(pos + 1).run();
      }
      action();
      setShowSlashMenu(false);
      setSlashQuery('');
      setSlashStartPos(null);
      setSubSlashIndex(null);
    },
    [editor, slashStartPos, manualInsertPos],
  );

  executeSlashCommandRef.current = executeSlashCommand;

  const handleEditorSlashKeyDown = useCallback(
    (view: any, event: KeyboardEvent) => {
      if (event.isComposing || view.composing || event.keyCode === 229) {
        return false;
      }
      if (!showSlashMenuRef.current || filteredSlashCommandsRef.current.length === 0) {
        return false;
      }
      const activeCmd = filteredSlashCommandsRef.current[selectedSlashIndexRef.current];
      const activeSubList = activeCmd?.children || [];
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        if (subSlashIndexRef.current !== null && activeSubList.length > 0) {
          setSubSlashIndex((prev) => ((prev ?? 0) + 1) % activeSubList.length);
        } else {
          setSelectedSlashIndex((prev) => (prev + 1) % filteredSlashCommandsRef.current.length);
          setSubSlashIndex(null);
        }
        return true;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        if (subSlashIndexRef.current !== null && activeSubList.length > 0) {
          setSubSlashIndex((prev) => ((prev ?? 0) - 1 + activeSubList.length) % activeSubList.length);
        } else {
          setSelectedSlashIndex(
            (prev) =>
              (prev - 1 + filteredSlashCommandsRef.current.length) %
              filteredSlashCommandsRef.current.length,
          );
          setSubSlashIndex(null);
        }
        return true;
      }
      if (event.key === 'ArrowRight') {
        if (activeSubList.length > 0 && subSlashIndexRef.current === null) {
          event.preventDefault();
          setSubSlashIndex(0);
          return true;
        }
        return false;
      }
      if (event.key === 'ArrowLeft') {
        if (subSlashIndexRef.current !== null) {
          event.preventDefault();
          setSubSlashIndex(null);
          return true;
        }
        return false;
      }
      if (event.key === 'Enter') {
        event.preventDefault();
        if (subSlashIndexRef.current !== null && activeSubList[subSlashIndexRef.current]?.action) {
          executeSlashCommandRef.current?.(activeSubList[subSlashIndexRef.current].action!);
        } else if (activeSubList.length > 0) {
          setSubSlashIndex(0);
        } else if (activeCmd?.action) {
          executeSlashCommandRef.current?.(activeCmd.action);
        }
        return true;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        if (subSlashIndexRef.current !== null) {
          setSubSlashIndex(null);
        } else {
          dismissSlashMenu();
        }
        return true;
      }
      return false;
    },
    [dismissSlashMenu],
  );

  const handleEditorSlashUpdate = useCallback((ed: Editor) => {
    if (!ed.isFocused) return;
    const { from } = ed.state.selection;
    const resolved = ed.state.doc.resolve(from);
    const lineStart = resolved.start();
    const textBefore = ed.state.doc.textBetween(lineStart, from, '\n', '\0');
    const lastSlashIndex = textBefore.lastIndexOf('/');
    if (lastSlashIndex === 0 || (lastSlashIndex > 0 && /\s/.test(textBefore[lastSlashIndex - 1]))) {
      const query = textBefore.slice(lastSlashIndex + 1);
      if (!/\s/.test(query)) {
        const slashPos = lineStart + lastSlashIndex;
        setSlashStartPos(slashPos);
        setSlashQuery(query);

        const domSelection = window.getSelection();
        if (domSelection && domSelection.rangeCount > 0) {
          const rect = domSelection.getRangeAt(0).getBoundingClientRect();
          if (rect && rect.top > 0) {
            setManualInsertPos(null);
            setTablePickerOnly(false);
            setSlashMenuPos(rect);
            setShowSlashMenu(true);
            return;
          }
        }
      }
    }
    setShowSlashMenu(false);
    setSlashQuery('');
    setSlashStartPos(null);
    setSubSlashIndex(null);
  }, []);

  return {
    showSlashMenu,
    slashMenuPos,
    tablePickerOnly,
    slashQuery,
    selectedSlashIndex,
    subSlashIndex,
    setSelectedSlashIndex,
    setSubSlashIndex,
    slashCommands,
    filteredSlashCommands,
    dismissSlashMenu,
    openInsertMenu,
    executeSlashCommand,
    handleEditorSlashKeyDown,
    handleEditorSlashUpdate,
  };
}
