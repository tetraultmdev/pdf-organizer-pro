import React, { useState, useEffect, useRef, useCallback } from "react";
import { useParams, Link, useLocation } from "wouter";
import {
  useGetDocument,
  useGetDocumentContent,
  useUpdateDocument,
  useUpdateDocumentContent,
  useListFolders,
  getGetDocumentQueryKey,
  getListDocumentsQueryKey,
  getGetDocumentStatsQueryKey,
  useDeleteDocument,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Document, Page, pdfjs } from "react-pdf";
import {
  FileTextIcon, StarIcon, ArrowLeftIcon, DownloadIcon, FolderIcon,
  TagsIcon, TrashIcon, SaveIcon, PlusIcon, ChevronUpIcon, ChevronDownIcon,
  Loader2Icon, PencilIcon, EyeIcon, CheckIcon, MousePointerIcon, TypeIcon,
  BoldIcon, ItalicIcon,
} from "lucide-react";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Separator } from "@/components/ui/separator";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import "react-pdf/dist/esm/Page/AnnotationLayer.css";
import "react-pdf/dist/esm/Page/TextLayer.css";

pdfjs.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjs.version}/pdf.worker.min.mjs`;

// ─── Helpers ────────────────────────────────────────────────────────────────

function formatBytes(bytes: number, decimals = 2) {
  if (!bytes) return "0 Bytes";
  const k = 1024;
  const sizes = ["Bytes", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(decimals < 0 ? 0 : decimals)) + " " + sizes[i];
}

function base64ToBytes(base64: string): Uint8Array {
  const raw = base64.includes(",") ? base64.split(",")[1] : base64;
  const binary = atob(raw);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function bytesToBlobPart(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function hexToRgb(hex: string) {
  const h = hex.replace("#", "");
  return {
    r: parseInt(h.substring(0, 2), 16) / 255,
    g: parseInt(h.substring(2, 4), 16) / 255,
    b: parseInt(h.substring(4, 6), 16) / 255,
  };
}

// ─── Floating inline editor ─────────────────────────────────────────────────

function detectFontStyle(element: HTMLElement): TextFontStyle {
  const style = window.getComputedStyle(element);
  const weight = Number.parseInt(style.fontWeight, 10);
  const fontHints = `${style.fontFamily} ${element.style.fontFamily} ${element.style.fontWeight} ${element.style.fontStyle}`.toLowerCase();
  const isBold =
    style.fontWeight === "bold" ||
    (!Number.isNaN(weight) && weight >= 600) ||
    /\b(bold|black|heavy|semibold|semi-bold|demibold|demi-bold|medium)\b/.test(fontHints);
  const isItalic =
    style.fontStyle === "italic" ||
    style.fontStyle === "oblique" ||
    /\b(italic|oblique)\b/.test(fontHints);

  if (isBold && isItalic) return "boldItalic";
  if (isBold) return "bold";
  if (isItalic) return "italic";
  return "regular";
}

function standardFontForStyle(fontStyle: TextFontStyle) {
  switch (fontStyle) {
    case "bold":
      return StandardFonts.HelveticaBold;
    case "italic":
      return StandardFonts.HelveticaOblique;
    case "boldItalic":
      return StandardFonts.HelveticaBoldOblique;
    default:
      return StandardFonts.Helvetica;
  }
}

function textFontStyleFromFlags(isBold: boolean, isItalic: boolean): TextFontStyle {
  if (isBold && isItalic) return "boldItalic";
  if (isBold) return "bold";
  if (isItalic) return "italic";
  return "regular";
}

type EditTool = "select" | "addText";
type FloatingEditorKind = "add" | "replace" | "overlay";
type TextFontStyle = "regular" | "bold" | "italic" | "boldItalic";
type EmbeddedPdfFont = Awaited<ReturnType<PDFDocument["embedFont"]>>;

const DEFAULT_TEXT_BOX_WIDTH_PX = 360;
const MIN_TEXT_BOX_WIDTH_PX = 180;

interface FloatingEditorState {
  id?: string;
  kind: FloatingEditorKind;
  screenX: number;
  screenY: number;
  pdfX: number;
  pdfY: number;
  initialText: string;
  widthPx?: number;
  pdfWidth?: number;
  pdfHeight?: number;
  fontSize: number;
  color: string;
  fontStyle: TextFontStyle;
}

interface TextOverlay {
  id: string;
  pageNumber: number;
  pdfX: number;
  pdfY: number;
  pdfWidth?: number;
  pdfHeight?: number;
  text: string;
  fontSize: number;
  color: string;
  fontStyle: TextFontStyle;
  coverOriginal: boolean;
}

function wrapTextForPdf(text: string, font: EmbeddedPdfFont, size: number, maxWidth?: number) {
  if (!maxWidth) return text.split("\n");

  return text.split("\n").flatMap((paragraph) => {
    if (!paragraph) return [""];

    const lines: string[] = [];
    let line = "";

    paragraph.split(/\s+/).forEach((word) => {
      const candidate = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        line = candidate;
        return;
      }

      if (line) lines.push(line);

      if (font.widthOfTextAtSize(word, size) <= maxWidth) {
        line = word;
        return;
      }

      let fragment = "";
      for (const char of word) {
        const next = `${fragment}${char}`;
        if (font.widthOfTextAtSize(next, size) <= maxWidth || !fragment) {
          fragment = next;
        } else {
          lines.push(fragment);
          fragment = char;
        }
      }
      line = fragment;
    });

    if (line) lines.push(line);
    return lines.length ? lines : [""];
  });
}

interface FloatingEditorProps {
  x: number;
  y: number;
  fontSize: number; // in screen pixels
  color: string;
  fontStyle?: TextFontStyle;
  initialValue?: string;
  width?: number;
  onCommit: (text: string) => void;
  onCancel: () => void;
}

function FloatingEditor({ x, y, fontSize, color, fontStyle = "regular", initialValue = "", width, onCommit, onCancel }: FloatingEditorProps) {
  const [value, setValue] = useState(initialValue);
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { ref.current?.focus(); }, []);

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") { e.preventDefault(); onCancel(); }
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); onCommit(value); }
  }

  function handleBlur() {
    // small delay so a click on a button doesn't immediately cancel
    setTimeout(() => { if (document.activeElement !== ref.current) onCommit(value); }, 100);
  }

  return (
    <div
      className="absolute z-20"
      style={{ left: x, top: y }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <textarea
        ref={ref}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={handleKeyDown}
        onBlur={handleBlur}
        rows={1}
        placeholder="Type here…"
        className="min-w-[140px] max-w-[360px] border-2 border-primary shadow-lg rounded px-2 py-1 bg-white/95 backdrop-blur-sm resize outline-none leading-snug"
        style={{
          fontSize: `${fontSize}px`,
          color,
          fontWeight: fontStyle === "bold" || fontStyle === "boldItalic" ? 700 : 400,
          fontStyle: fontStyle === "italic" || fontStyle === "boldItalic" ? "italic" : "normal",
          lineHeight: 1.25,
          fontFamily: "Helvetica, Arial, sans-serif",
          width,
        }}
        data-testid="floating-editor"
      />
      <div className="flex gap-1 mt-1">
        <button
          className="text-[10px] bg-primary text-primary-foreground rounded px-2 py-0.5 hover:opacity-90"
          onMouseDown={(e) => { e.preventDefault(); onCommit(value); }}
        >
          ↵ Confirm
        </button>
        <button
          className="text-[10px] bg-muted text-muted-foreground rounded px-2 py-0.5 hover:opacity-90"
          onMouseDown={(e) => { e.preventDefault(); onCancel(); }}
        >
          Esc Cancel
        </button>
      </div>
    </div>
  );
}

// ─── Main page ───────────────────────────────────────────────────────────────

export default function DocumentViewPage() {
  const { id } = useParams<{ id: string }>();
  const docId = parseInt(id, 10);
  const [, setLocation] = useLocation();

  // ── API hooks
  const { data: document, isLoading: docLoading } = useGetDocument(docId, {
    query: { enabled: !!docId, queryKey: getGetDocumentQueryKey(docId) },
  });
  const { data: content, isLoading: contentLoading } = useGetDocumentContent(docId, {
    query: { enabled: !!docId, queryKey: ["/api/documents", docId, "content"] },
  });
  const { data: folders } = useListFolders();
  const updateDoc = useUpdateDocument();
  const updateContent = useUpdateDocumentContent();
  const deleteDoc = useDeleteDocument();
  const queryClient = useQueryClient();

  // ── PDF viewer state
  const [numPages, setNumPages] = useState<number | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);

  // ── In-memory editing bytes
  const currentBytesRef = useRef<Uint8Array | null>(null);
  const [hasEdits, setHasEdits] = useState(false);
  const [isSavingContent, setIsSavingContent] = useState(false);

  // ── PDF page dimensions (points) — one entry per page
  const pdfPageDimsRef = useRef<Array<{ w: number; h: number }>>([]);

  // ── Inline edit mode
  const [isEditMode, setIsEditMode] = useState(false);
  const [editTool, setEditTool] = useState<EditTool>("select");
  const [editorFontSize, setEditorFontSize] = useState(14); // points / screen px (same ratio at scale=1)
  const [editorColor, setEditorColor] = useState("#1a1a1a");
  const [editorFontStyle, setEditorFontStyle] = useState<TextFontStyle>("regular");
  const [textOverlays, setTextOverlays] = useState<TextOverlay[]>([]);
  const [floatingEditor, setFloatingEditor] = useState<FloatingEditorState | null>(null);

  // ── The div that directly wraps <Document><Page/></Document>
  const pdfWrapperRef = useRef<HTMLDivElement>(null);
  const [pageRenderWidth, setPageRenderWidth] = useState(680);

  // ── Metadata form
  const [name, setName] = useState("");
  const [folderId, setFolderId] = useState<number | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState("");
  const initializedRef = useRef<number | null>(null);

  // Sync render width with container
  useEffect(() => {
    const el = pdfWrapperRef.current?.parentElement;
    if (!el) return;
    const obs = new ResizeObserver(() => {
      const available = el.clientWidth - 32; // 16px padding each side
      setPageRenderWidth(Math.max(300, Math.min(available, 820)));
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const rebuildBlobUrl = useCallback((bytes: Uint8Array) => {
    const blob = new Blob([bytesToBlobPart(bytes)], { type: "application/pdf" });
    const url = URL.createObjectURL(blob);
    setPdfUrl((prev) => { if (prev) URL.revokeObjectURL(prev); return url; });
  }, []);

  useEffect(() => {
    if (!content?.contentBase64) return;
    const bytes = base64ToBytes(content.contentBase64);
    currentBytesRef.current = bytes;
    setTextOverlays([]);
    setFloatingEditor(null);
    setHasEdits(false);
    rebuildBlobUrl(bytes);
    PDFDocument.load(bytes).then((pdfDoc) => {
      pdfPageDimsRef.current = pdfDoc.getPages().map((p) => {
        const s = p.getSize();
        return { w: s.width, h: s.height };
      });
    });
  }, [content, rebuildBlobUrl]);

  useEffect(() => {
    if (document && initializedRef.current !== document.id) {
      initializedRef.current = document.id;
      setName(document.name);
      setFolderId(document.folderId ?? null);
      setTags(document.tags || []);
    }
  }, [document]);

  // ─── PDF editing ──────────────────────────────────────────────────────────

  async function getCurrentPdfDoc() {
    if (!currentBytesRef.current) throw new Error("No PDF loaded");
    return PDFDocument.load(currentBytesRef.current);
  }

  async function applyAndPreview(pdfDoc: PDFDocument) {
    const bytes = await pdfDoc.save();
    currentBytesRef.current = bytes;
    pdfPageDimsRef.current = pdfDoc.getPages().map((p) => {
      const s = p.getSize();
      return { w: s.width, h: s.height };
    });
    rebuildBlobUrl(bytes);
    setHasEdits(true);
    setNumPages(pdfDoc.getPageCount());
  }

  // ─── Inline click handler ─────────────────────────────────────────────────

  async function flattenTextOverlays(pdfDoc: PDFDocument, overlaysToFlatten: TextOverlay[]) {
    if (!overlaysToFlatten.length) return;
    const fonts = new Map<TextFontStyle, EmbeddedPdfFont>();

    async function getFont(fontStyle: TextFontStyle) {
      const existing = fonts.get(fontStyle);
      if (existing) return existing;
      const font = await pdfDoc.embedFont(standardFontForStyle(fontStyle));
      fonts.set(fontStyle, font);
      return font;
    }

    for (const overlay of overlaysToFlatten) {
      const page = pdfDoc.getPage(overlay.pageNumber - 1);
      const font = await getFont(overlay.fontStyle);
      const { r, g, b } = hexToRgb(overlay.color);
      const size = Math.max(6, Math.min(96, overlay.fontSize));

      if (overlay.coverOriginal && overlay.pdfWidth && overlay.pdfHeight) {
        page.drawRectangle({
          x: overlay.pdfX - 1,
          y: overlay.pdfY - overlay.pdfHeight * 0.35,
          width: overlay.pdfWidth + 2,
          height: overlay.pdfHeight * 1.2,
          color: rgb(1, 1, 1),
        });
      }

      wrapTextForPdf(overlay.text, font, size, overlay.pdfWidth).forEach((line, i) => {
        if (!line) return;
        page.drawText(line, {
          x: overlay.pdfX,
          y: overlay.pdfY - i * size * 1.35,
          size,
          font,
          color: rgb(r, g, b),
        });
      });
    }
  }

  async function flattenPendingTextEdits() {
    if (!textOverlays.length) return false;
    const pdfDoc = await getCurrentPdfDoc();
    await flattenTextOverlays(pdfDoc, textOverlays);
    await applyAndPreview(pdfDoc);
    setTextOverlays([]);
    setFloatingEditor(null);
    return true;
  }

  const handleAddTextClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (floatingEditor) return;
    const wrapper = pdfWrapperRef.current;
    if (!wrapper) return;
    const rect = wrapper.getBoundingClientRect();
    const screenX = e.clientX - rect.left;
    const screenY = e.clientY - rect.top;

    const dim = pdfPageDimsRef.current[pageNumber - 1] ?? { w: 612, h: 792 };
    const scale = pageRenderWidth / dim.w;
    const pdfX = screenX / scale;
    const pdfY = dim.h - screenY / scale;
    const widthPx = Math.min(DEFAULT_TEXT_BOX_WIDTH_PX, Math.max(MIN_TEXT_BOX_WIDTH_PX, pageRenderWidth - screenX - 24));

    setFloatingEditor({
      kind: "add",
      screenX,
      screenY,
      pdfX,
      pdfY,
      initialText: "",
      widthPx,
      pdfWidth: widthPx / scale,
      fontSize: editorFontSize,
      color: editorColor,
      fontStyle: editorFontStyle,
    });
  }, [editorColor, editorFontSize, editorFontStyle, floatingEditor, pageNumber, pageRenderWidth]);

  const handleTextLayerClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (!isEditMode || editTool !== "select" || floatingEditor) return;
    const target = e.target as HTMLElement;
    if (target.closest("[data-text-overlay]")) return;
    const span = target.closest(".react-pdf__Page__textContent span") as HTMLElement | null;
    const text = span?.textContent?.trim();
    const wrapper = pdfWrapperRef.current;
    if (!span || !text || !wrapper) return;

    e.preventDefault();
    e.stopPropagation();

    const wrapperRect = wrapper.getBoundingClientRect();
    const spanRect = span.getBoundingClientRect();
    const screenX = spanRect.left - wrapperRect.left;
    const screenY = spanRect.top - wrapperRect.top;
    const dim = pdfPageDimsRef.current[pageNumber - 1] ?? { w: 612, h: 792 };
    const scale = pageRenderWidth / dim.w;
    const pdfX = screenX / scale;
    const pdfHeight = spanRect.height / scale;
    const pdfY = dim.h - (screenY + spanRect.height * 0.78) / scale;
    const detectedFontStyle = detectFontStyle(span);
    const fontStyle = detectedFontStyle === "regular" ? editorFontStyle : detectedFontStyle;
    const widthPx = Math.min(
      DEFAULT_TEXT_BOX_WIDTH_PX,
      Math.max(MIN_TEXT_BOX_WIDTH_PX, pageRenderWidth - screenX - 24, spanRect.width + 24),
    );

    setFloatingEditor({
      kind: "replace",
      screenX,
      screenY,
      pdfX,
      pdfY,
      initialText: text,
      widthPx,
      pdfWidth: widthPx / scale,
      pdfHeight,
      fontSize: Math.max(8, Math.round(pdfHeight * 0.9)),
      color: editorColor,
      fontStyle,
    });
  }, [editTool, editorColor, editorFontStyle, floatingEditor, isEditMode, pageNumber, pageRenderWidth]);

  const handleEditOverlay = useCallback((overlay: TextOverlay) => {
    const dim = pdfPageDimsRef.current[overlay.pageNumber - 1] ?? { w: 612, h: 792 };
    const scale = pageRenderWidth / dim.w;
    const fontSizePx = overlay.fontSize * scale;

    setPageNumber(overlay.pageNumber);
    setFloatingEditor({
      id: overlay.id,
      kind: "overlay",
      screenX: overlay.pdfX * scale,
      screenY: (dim.h - overlay.pdfY) * scale - fontSizePx,
      pdfX: overlay.pdfX,
      pdfY: overlay.pdfY,
      initialText: overlay.text,
      widthPx: overlay.pdfWidth ? Math.max(MIN_TEXT_BOX_WIDTH_PX, overlay.pdfWidth * scale + 24) : DEFAULT_TEXT_BOX_WIDTH_PX,
      pdfWidth: overlay.pdfWidth,
      pdfHeight: overlay.pdfHeight,
      fontSize: overlay.fontSize,
      color: overlay.color,
      fontStyle: overlay.fontStyle,
    });
  }, [pageRenderWidth]);

  const handleCommitText = useCallback(async (text: string) => {
    const editor = floatingEditor;
    setFloatingEditor(null);
    if (!editor) return;
    if (!text.trim()) {
      if (editor.kind === "overlay" && editor.id) {
        setTextOverlays((items) => items.filter((item) => item.id !== editor.id));
        setHasEdits(true);
        toast.success("Text edit removed");
      }
      return;
    }

    try {
      if (editor.kind === "overlay" && editor.id) {
        setTextOverlays((items) => items.map((item) => (
          item.id === editor.id ? { ...item, text, fontSize: editor.fontSize, color: editor.color, fontStyle: editor.fontStyle } : item
        )));
        setHasEdits(true);
        toast.success("Text updated");
        return;
      }

      const remainingPageWidth = (pdfPageDimsRef.current[pageNumber - 1]?.w ?? 612) - editor.pdfX - 12;
      setTextOverlays((items) => [...items, {
        id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        pageNumber,
        pdfX: editor.pdfX,
        pdfY: editor.pdfY,
        pdfWidth: Math.max(72, Math.min(editor.pdfWidth ?? remainingPageWidth, remainingPageWidth)),
        pdfHeight: editor.pdfHeight,
        text,
        fontSize: editor.fontSize,
        color: editor.color,
        fontStyle: editor.fontStyle,
        coverOriginal: editor.kind === "replace",
      }]);
      setHasEdits(true);
      toast.success(editor.kind === "replace" ? "Text replacement staged" : "Text added");
    } catch {
      toast.error("Failed to stage text edit");
    }
  }, [floatingEditor, pageNumber]);

  // ─── Page management ──────────────────────────────────────────────────────

  async function handleAddPage() {
    try {
      await flattenPendingTextEdits();
      const pdfDoc = await getCurrentPdfDoc();
      const ref = pdfDoc.getPageCount() > 0 ? pdfDoc.getPage(pageNumber - 1) : null;
      const w = ref?.getWidth() ?? 612;
      const h = ref?.getHeight() ?? 792;
      pdfDoc.insertPage(pageNumber, [w, h]);
      await applyAndPreview(pdfDoc);
      setPageNumber(pageNumber + 1);
      toast.success("Page added");
    } catch { toast.error("Failed to add page"); }
  }

  async function handleDeletePage() {
    try {
      await flattenPendingTextEdits();
      const pdfDoc = await getCurrentPdfDoc();
      if (pdfDoc.getPageCount() <= 1) { toast.error("Cannot delete the only page"); return; }
      pdfDoc.removePage(pageNumber - 1);
      const newCount = pdfDoc.getPageCount();
      await applyAndPreview(pdfDoc);
      setPageNumber(Math.min(pageNumber, newCount));
      toast.success("Page deleted");
    } catch { toast.error("Failed to delete page"); }
  }

  async function handleMovePage(dir: "up" | "down") {
    try {
      await flattenPendingTextEdits();
      const pdfDoc = await getCurrentPdfDoc();
      const count = pdfDoc.getPageCount();
      const idx = pageNumber - 1;
      const targetIdx = dir === "up" ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= count) return;

      const [moved] = await pdfDoc.copyPages(pdfDoc, [idx]);
      const [target] = await pdfDoc.copyPages(pdfDoc, [targetIdx]);
      pdfDoc.removePage(Math.max(idx, targetIdx));
      pdfDoc.removePage(Math.min(idx, targetIdx));
      if (dir === "up") { pdfDoc.insertPage(targetIdx, moved); pdfDoc.insertPage(idx, target); }
      else              { pdfDoc.insertPage(idx, target); pdfDoc.insertPage(targetIdx, moved); }

      await applyAndPreview(pdfDoc);
      setPageNumber(targetIdx + 1);
      toast.success(`Page moved ${dir}`);
    } catch { toast.error("Failed to move page"); }
  }

  async function handleSaveContent() {
    if (!currentBytesRef.current) return;
    setIsSavingContent(true);
    try {
      if (textOverlays.length) {
        const pdfDoc = await getCurrentPdfDoc();
        await flattenTextOverlays(pdfDoc, textOverlays);
        const bytes = await pdfDoc.save();
        currentBytesRef.current = bytes;
        pdfPageDimsRef.current = pdfDoc.getPages().map((p) => {
          const s = p.getSize();
          return { w: s.width, h: s.height };
        });
        rebuildBlobUrl(bytes);
        setTextOverlays([]);
        setFloatingEditor(null);
        setNumPages(pdfDoc.getPageCount());
      }
      const base64 = bytesToBase64(currentBytesRef.current);
      await updateContent.mutateAsync({ id: docId, data: { contentBase64: base64 } });
      queryClient.invalidateQueries({ queryKey: getGetDocumentQueryKey(docId) });
      queryClient.invalidateQueries({ queryKey: getListDocumentsQueryKey() });
      queryClient.invalidateQueries({ queryKey: getGetDocumentStatsQueryKey() });
      setHasEdits(false);
      toast.success("PDF saved");
    } catch { toast.error("Failed to save"); }
    finally { setIsSavingContent(false); }
  }

  // ─── Metadata ─────────────────────────────────────────────────────────────

  function handleSaveMeta() {
    updateDoc.mutate({ id: docId, data: { name, folderId, tags } }, {
      onSuccess: () => {
        toast.success("Saved");
        queryClient.invalidateQueries({ queryKey: getGetDocumentQueryKey(docId) });
        queryClient.invalidateQueries({ queryKey: getListDocumentsQueryKey() });
      },
      onError: () => toast.error("Failed to save"),
    });
  }

  function handleToggleStar() {
    if (!document) return;
    updateDoc.mutate({ id: docId, data: { starred: !document.starred } }, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getGetDocumentQueryKey(docId) });
        queryClient.invalidateQueries({ queryKey: getListDocumentsQueryKey() });
      },
    });
  }

  function handleDelete() {
    if (!confirm("Delete this document? This cannot be undone.")) return;
    deleteDoc.mutate({ id: docId }, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getListDocumentsQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetDocumentStatsQueryKey() });
        setLocation("/documents");
      },
      onError: () => toast.error("Failed to delete"),
    });
  }

  function addTag(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" && tagInput.trim()) {
      e.preventDefault();
      if (!tags.includes(tagInput.trim())) setTags([...tags, tagInput.trim()]);
      setTagInput("");
    }
  }

  function toggleEditorFontStyle(part: "bold" | "italic") {
    const isBold = editorFontStyle === "bold" || editorFontStyle === "boldItalic";
    const isItalic = editorFontStyle === "italic" || editorFontStyle === "boldItalic";
    setEditorFontStyle(textFontStyleFromFlags(
      part === "bold" ? !isBold : isBold,
      part === "italic" ? !isItalic : isItalic,
    ));
  }

  async function handleDownload() {
    if (!pdfUrl || !document) return;

    let downloadUrl = pdfUrl;
    if (textOverlays.length && currentBytesRef.current) {
      const pdfDoc = await getCurrentPdfDoc();
      await flattenTextOverlays(pdfDoc, textOverlays);
      const bytes = await pdfDoc.save();
      downloadUrl = URL.createObjectURL(new Blob([bytesToBlobPart(bytes)], { type: "application/pdf" }));
    }

    const a = window.document.createElement("a");
    a.href = downloadUrl;
    a.download = document.name.endsWith(".pdf") ? document.name : `${document.name}.pdf`;
    window.document.body.appendChild(a);
    a.click();
    window.document.body.removeChild(a);

    if (downloadUrl !== pdfUrl) URL.revokeObjectURL(downloadUrl);
  }

  // ─── Derived ──────────────────────────────────────────────────────────────

  const totalPages = numPages ?? document?.pageCount ?? 1;
  const currentPageDim = pdfPageDimsRef.current[pageNumber - 1] ?? { w: 612, h: 792 };
  const scale = pageRenderWidth / currentPageDim.w;
  const pageRenderHeight = currentPageDim.h * scale;

  // ─── Render ───────────────────────────────────────────────────────────────

  if (docLoading) {
    return (
      <div className="p-6 h-full flex gap-4">
        <Skeleton className="flex-1 h-full" />
        <Skeleton className="w-72 h-full" />
      </div>
    );
  }
  if (!document) {
    return <div className="p-6 text-center text-muted-foreground">Document not found.</div>;
  }

  return (
    <div className="flex flex-col h-full bg-background overflow-hidden">

      {/* ── Header ── */}
      <header className="border-b border-border px-4 py-2.5 bg-card flex items-center gap-3 shrink-0">
        <Button variant="ghost" size="icon" asChild className="shrink-0">
          <Link href="/documents"><ArrowLeftIcon className="w-4 h-4" /></Link>
        </Button>

        <FileTextIcon className="w-4 h-4 text-primary shrink-0" />
        <h1 className="text-base font-semibold truncate flex-1">{document.name}</h1>

        {hasEdits && (
          <span className="text-xs text-amber-600 font-medium bg-amber-50 border border-amber-200 px-2 py-0.5 rounded shrink-0">
            Unsaved edits
          </span>
        )}

        {/* Edit mode toggle */}
        <Button
          variant={isEditMode ? "default" : "outline"}
          size="sm"
          onClick={() => { setIsEditMode(!isEditMode); setFloatingEditor(null); setEditTool("select"); }}
          className="shrink-0 gap-1.5"
          data-testid="button-toggle-edit"
        >
          {isEditMode
            ? <><EyeIcon className="w-3.5 h-3.5" /> View</>
            : <><PencilIcon className="w-3.5 h-3.5" /> Edit</>
          }
        </Button>

        <Button variant="ghost" size="icon" onClick={handleToggleStar} className="shrink-0" data-testid="button-star">
          <StarIcon className={`w-4 h-4 ${document.starred ? "fill-yellow-500 text-yellow-500" : "text-muted-foreground"}`} />
        </Button>
        <Button variant="outline" size="sm" onClick={handleDownload} disabled={!pdfUrl} className="shrink-0" data-testid="button-download">
          <DownloadIcon className="w-3.5 h-3.5 mr-1.5" /> Download
        </Button>
      </header>

      {/* ── Edit mode toolbar ── */}
      {isEditMode && (
        <div className="border-b border-border bg-primary/5 px-4 py-2 flex items-center gap-4 shrink-0 flex-wrap">
          <div className="flex items-center gap-1 bg-background border rounded-md p-0.5">
            <Button
              variant={editTool === "select" ? "default" : "ghost"}
              size="sm"
              className="h-7 text-xs gap-1"
              onClick={() => { setEditTool("select"); setFloatingEditor(null); }}
              data-testid="tool-select-text"
            >
              <MousePointerIcon className="w-3 h-3" /> Edit Text
            </Button>
            <Button
              variant={editTool === "addText" ? "default" : "ghost"}
              size="sm"
              className="h-7 text-xs gap-1"
              onClick={() => { setEditTool("addText"); setFloatingEditor(null); }}
              data-testid="tool-add-text"
            >
              <TypeIcon className="w-3 h-3" /> Add Text
            </Button>
          </div>
          <span className="text-xs font-medium text-primary flex items-center gap-1.5">
            <PencilIcon className="w-3 h-3" />
            {editTool === "select" ? "Click existing text or a staged edit to change it" : "Click anywhere on the PDF to add text"}
          </span>
          <div className="flex items-center gap-2 ml-auto">
            <Label className="text-xs text-muted-foreground whitespace-nowrap">Font size</Label>
            <Input
              type="number" min="6" max="96"
              value={editorFontSize}
              onChange={(e) => setEditorFontSize(parseInt(e.target.value, 10) || 14)}
              className="h-7 w-16 text-xs bg-background"
              data-testid="input-font-size"
            />
            <Label className="text-xs text-muted-foreground">Color</Label>
            <input
              type="color"
              value={editorColor}
              onChange={(e) => setEditorColor(e.target.value)}
              className="h-7 w-9 rounded border border-input cursor-pointer"
              data-testid="input-color"
            />
            <Button
              variant={editorFontStyle === "bold" || editorFontStyle === "boldItalic" ? "default" : "outline"}
              size="sm"
              className="h-7 w-8 p-0"
              onClick={() => toggleEditorFontStyle("bold")}
              title="Bold"
              data-testid="button-bold"
            >
              <BoldIcon className="w-3.5 h-3.5" />
            </Button>
            <Button
              variant={editorFontStyle === "italic" || editorFontStyle === "boldItalic" ? "default" : "outline"}
              size="sm"
              className="h-7 w-8 p-0"
              onClick={() => toggleEditorFontStyle("italic")}
              title="Italic"
              data-testid="button-italic"
            >
              <ItalicIcon className="w-3.5 h-3.5" />
            </Button>
            <Separator orientation="vertical" className="h-5" />
            <Button variant="outline" size="sm" className="h-7 text-xs gap-1" onClick={handleAddPage} data-testid="button-add-page">
              <PlusIcon className="w-3 h-3" /> Page
            </Button>
            <Button variant="outline" size="sm" className="h-7 text-xs" onClick={handleDeletePage} disabled={totalPages <= 1} data-testid="button-del-page">
              <TrashIcon className="w-3 h-3" />
            </Button>
            <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => handleMovePage("up")} disabled={pageNumber <= 1} data-testid="button-page-up">
              <ChevronUpIcon className="w-3 h-3" />
            </Button>
            <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => handleMovePage("down")} disabled={pageNumber >= totalPages} data-testid="button-page-down">
              <ChevronDownIcon className="w-3 h-3" />
            </Button>
            <Separator orientation="vertical" className="h-5" />
            <Button
              size="sm"
              className="h-7 text-xs gap-1"
              onClick={handleSaveContent}
              disabled={!hasEdits || isSavingContent}
              data-testid="button-save-pdf"
            >
              {isSavingContent
                ? <Loader2Icon className="w-3 h-3 animate-spin" />
                : <CheckIcon className="w-3 h-3" />
              }
              Save PDF
            </Button>
          </div>
        </div>
      )}

      {/* ── Body ── */}
      <div className="flex-1 flex overflow-hidden">

        {/* PDF area */}
        <div className="flex-1 overflow-auto bg-muted/30 flex flex-col items-center py-8 px-4 gap-6">
          {contentLoading ? (
            <Skeleton style={{ width: pageRenderWidth, height: Math.round(pageRenderWidth * 1.3) }} />
          ) : pdfUrl ? (
            <>
              {/* Wrapper: sizes to match the rendered page exactly */}
              <div
                ref={pdfWrapperRef}
                className="relative shadow-xl shadow-black/10"
                style={{ width: pageRenderWidth, height: pageRenderHeight || undefined }}
                onClickCapture={handleTextLayerClick}
                data-testid="pdf-wrapper"
              >
                <Document
                  file={pdfUrl}
                  onLoadSuccess={({ numPages: n }) => setNumPages(n)}
                  loading={null}
                  error={<div className="p-20 text-center text-destructive">Failed to render PDF.</div>}
                >
                  <Page
                    pageNumber={pageNumber}
                    width={pageRenderWidth}
                    renderTextLayer={!isEditMode || editTool === "select"}
                    renderAnnotationLayer={!isEditMode}
                  />
                </Document>

                {textOverlays
                  .filter((overlay) => overlay.pageNumber === pageNumber)
                  .map((overlay) => {
                    const overlayFontSizePx = overlay.fontSize * scale;
                    const left = overlay.pdfX * scale;
                    const top = (currentPageDim.h - overlay.pdfY) * scale - overlayFontSizePx;
                    const width = overlay.pdfWidth ? overlay.pdfWidth * scale : DEFAULT_TEXT_BOX_WIDTH_PX;
                    const height = overlay.pdfHeight ? overlay.pdfHeight * scale : overlayFontSizePx * 1.25;

                    return (
                      <button
                        key={overlay.id}
                        type="button"
                        data-text-overlay="true"
                        className="absolute z-10 text-left whitespace-pre-wrap px-0.5 outline-none ring-1 ring-primary/30 hover:ring-primary focus:ring-primary bg-white/95"
                        style={{
                          left,
                          top,
                          width,
                          maxWidth: Math.max(120, pageRenderWidth - left),
                          minHeight: height,
                          fontSize: `${overlayFontSizePx}px`,
                          fontWeight: overlay.fontStyle === "bold" || overlay.fontStyle === "boldItalic" ? 700 : 400,
                          fontStyle: overlay.fontStyle === "italic" || overlay.fontStyle === "boldItalic" ? "italic" : "normal",
                          lineHeight: 1.25,
                          color: overlay.color,
                          fontFamily: "Helvetica, Arial, sans-serif",
                          cursor: isEditMode ? "text" : "default",
                        }}
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          if (isEditMode) handleEditOverlay(overlay);
                        }}
                      >
                        {overlay.text}
                      </button>
                    );
                  })}

                {/* Click-to-add overlay */}
                {isEditMode && editTool === "addText" && (
                  <div
                    className="absolute inset-0 z-10"
                    style={{ cursor: floatingEditor ? "default" : "text" }}
                    onClick={handleAddTextClick}
                    data-testid="edit-overlay"
                  />
                )}

                {/* Floating inline text editor */}
                {floatingEditor && (
                  <FloatingEditor
                    x={floatingEditor.screenX}
                    y={floatingEditor.screenY}
                    fontSize={Math.max(10, floatingEditor.fontSize * scale)}
                    color={floatingEditor.color}
                    fontStyle={floatingEditor.fontStyle}
                    initialValue={floatingEditor.initialText}
                    width={floatingEditor.widthPx}
                    onCommit={handleCommitText}
                    onCancel={() => setFloatingEditor(null)}
                  />
                )}
              </div>

              {isEditMode && (
                <p className="text-xs text-muted-foreground text-center">
                  Press <kbd className="bg-muted border rounded px-1">Enter</kbd> to confirm text &nbsp;·&nbsp;
                  <kbd className="bg-muted border rounded px-1">Shift+Enter</kbd> for new line &nbsp;·&nbsp;
                  <kbd className="bg-muted border rounded px-1">Esc</kbd> to cancel
                </p>
              )}
            </>
          ) : (
            <div className="flex flex-col items-center justify-center flex-1 text-muted-foreground">
              <FileTextIcon className="w-16 h-16 mb-4 opacity-20" />
              <p>No PDF content yet</p>
            </div>
          )}

          {/* Page navigation */}
          {totalPages > 1 && (
            <div className="sticky bottom-4 bg-card border shadow-md rounded-full px-4 py-2 flex items-center gap-3">
              <Button variant="ghost" size="sm" onClick={() => setPageNumber((p) => Math.max(1, p - 1))} disabled={pageNumber <= 1} data-testid="button-prev-page">
                Prev
              </Button>
              <span className="text-sm font-medium tabular-nums">{pageNumber} / {totalPages}</span>
              <Button variant="ghost" size="sm" onClick={() => setPageNumber((p) => Math.min(totalPages, p + 1))} disabled={pageNumber >= totalPages} data-testid="button-next-page">
                Next
              </Button>
            </div>
          )}
        </div>

        {/* ── Right sidebar ── */}
        <div className="w-72 border-l border-border bg-sidebar shrink-0 flex flex-col overflow-hidden">
          <Tabs defaultValue="details" className="flex flex-col h-full">
            <TabsList className="w-full rounded-none border-b h-10 shrink-0">
              <TabsTrigger value="details" className="flex-1 text-xs">Details</TabsTrigger>
            </TabsList>

            <TabsContent value="details" className="flex-1 overflow-y-auto p-5 space-y-5 mt-0">
              <div className="space-y-4">
                <div>
                  <Label className="text-xs text-muted-foreground mb-1.5 block">Name</Label>
                  <Input value={name} onChange={(e) => setName(e.target.value)} className="bg-background" data-testid="input-name" />
                </div>
                <div>
                  <Label className="text-xs text-muted-foreground mb-1.5 flex items-center gap-1.5">
                    <FolderIcon className="w-3.5 h-3.5" /> Folder
                  </Label>
                  <Select value={folderId ? folderId.toString() : "none"} onValueChange={(v) => setFolderId(v === "none" ? null : parseInt(v, 10))}>
                    <SelectTrigger className="bg-background" data-testid="select-folder">
                      <SelectValue placeholder="No folder" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">No folder</SelectItem>
                      {folders?.map((f) => <SelectItem key={f.id} value={f.id.toString()}>{f.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="text-xs text-muted-foreground mb-1.5 flex items-center gap-1.5">
                    <TagsIcon className="w-3.5 h-3.5" /> Tags
                  </Label>
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {tags.map((tag) => (
                      <Badge key={tag} variant="secondary" className="pr-1 font-normal text-xs">
                        {tag}
                        <button className="ml-1 hover:text-destructive" onClick={() => setTags(tags.filter((t) => t !== tag))}>×</button>
                      </Badge>
                    ))}
                  </div>
                  <Input placeholder="Add tag + Enter" value={tagInput} onChange={(e) => setTagInput(e.target.value)} onKeyDown={addTag} className="bg-background text-sm h-8" data-testid="input-tag" />
                </div>
              </div>

              <Button className="w-full" onClick={handleSaveMeta} disabled={updateDoc.isPending} data-testid="button-save-meta">
                {updateDoc.isPending ? <Loader2Icon className="w-4 h-4 mr-2 animate-spin" /> : <SaveIcon className="w-4 h-4 mr-2" />}
                Save Details
              </Button>

              <Separator />

              <div className="space-y-1.5 text-xs text-muted-foreground">
                <div className="flex justify-between"><span>Created</span><span>{new Date(document.createdAt).toLocaleDateString()}</span></div>
                <div className="flex justify-between"><span>Modified</span><span>{new Date(document.updatedAt).toLocaleDateString()}</span></div>
                <div className="flex justify-between"><span>Pages</span><span>{totalPages}</span></div>
                <div className="flex justify-between"><span>Size</span><span>{formatBytes(document.sizeBytes)}</span></div>
              </div>

              <Separator />

              <Button variant="destructive" className="w-full" onClick={handleDelete} data-testid="button-delete">
                <TrashIcon className="w-4 h-4 mr-2" /> Delete Document
              </Button>
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </div>
  );
}
