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
  FileTextIcon,
  StarIcon,
  ArrowLeftIcon,
  DownloadIcon,
  FolderIcon,
  TagsIcon,
  TrashIcon,
  SaveIcon,
  PlusIcon,
  ChevronUpIcon,
  ChevronDownIcon,
  TypeIcon,
  Loader2Icon,
  FilePlusIcon,
} from "lucide-react";
import { PDFDocument, StandardFonts, rgb, degrees } from "pdf-lib";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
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

function formatBytes(bytes: number, decimals = 2) {
  if (!bytes) return "0 Bytes";
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ["Bytes", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + " " + sizes[i];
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

export default function DocumentViewPage() {
  const { id } = useParams<{ id: string }>();
  const docId = parseInt(id, 10);
  const [, setLocation] = useLocation();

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

  // PDF viewer state
  const [numPages, setNumPages] = useState<number | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);

  // In-memory bytes for editing
  const currentBytesRef = useRef<Uint8Array | null>(null);
  const [hasEdits, setHasEdits] = useState(false);
  const [isSavingContent, setIsSavingContent] = useState(false);

  // Metadata form state
  const [name, setName] = useState("");
  const [folderId, setFolderId] = useState<number | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState("");
  const initializedForId = useRef<number | null>(null);

  // Text annotation state
  const [annotText, setAnnotText] = useState("");
  const [annotFontSize, setAnnotFontSize] = useState("14");
  const [annotX, setAnnotX] = useState("50");
  const [annotY, setAnnotY] = useState("50");
  const [annotColor, setAnnotColor] = useState("#1a1a1a");
  const [isApplying, setIsApplying] = useState(false);

  useEffect(() => {
    if (document && initializedForId.current !== document.id) {
      initializedForId.current = document.id;
      setName(document.name);
      setFolderId(document.folderId ?? null);
      setTags(document.tags || []);
    }
  }, [document]);

  const rebuildBlobUrl = useCallback((bytes: Uint8Array) => {
    const blob = new Blob([bytes], { type: "application/pdf" });
    const url = URL.createObjectURL(blob);
    setPdfUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return url;
    });
  }, []);

  useEffect(() => {
    if (content?.contentBase64) {
      const bytes = base64ToBytes(content.contentBase64);
      currentBytesRef.current = bytes;
      rebuildBlobUrl(bytes);
    }
  }, [content, rebuildBlobUrl]);

  // ─── PDF editing helpers ────────────────────────────────────────────────

  async function getCurrentPdfDoc(): Promise<PDFDocument> {
    const bytes = currentBytesRef.current;
    if (!bytes) throw new Error("No PDF loaded");
    return PDFDocument.load(bytes);
  }

  async function applyAndPreview(pdfDoc: PDFDocument) {
    const bytes = await pdfDoc.save();
    currentBytesRef.current = bytes;
    rebuildBlobUrl(bytes);
    setHasEdits(true);
    setNumPages(pdfDoc.getPageCount());
  }

  async function handleAddPage() {
    try {
      const pdfDoc = await getCurrentPdfDoc();
      const [w, h] = pdfDoc.getPageCount() > 0
        ? [pdfDoc.getPage(pageNumber - 1).getWidth(), pdfDoc.getPage(pageNumber - 1).getHeight()]
        : [612, 792];
      pdfDoc.insertPage(pageNumber, [w, h]);
      await applyAndPreview(pdfDoc);
      setPageNumber(pageNumber + 1);
      toast.success("Blank page added");
    } catch {
      toast.error("Failed to add page");
    }
  }

  async function handleDeletePage() {
    try {
      const pdfDoc = await getCurrentPdfDoc();
      if (pdfDoc.getPageCount() <= 1) {
        toast.error("Cannot delete the only page");
        return;
      }
      pdfDoc.removePage(pageNumber - 1);
      const newCount = pdfDoc.getPageCount();
      await applyAndPreview(pdfDoc);
      setPageNumber(Math.min(pageNumber, newCount));
      toast.success("Page deleted");
    } catch {
      toast.error("Failed to delete page");
    }
  }

  async function handleMovePage(direction: "up" | "down") {
    try {
      const pdfDoc = await getCurrentPdfDoc();
      const count = pdfDoc.getPageCount();
      const idx = pageNumber - 1;
      const targetIdx = direction === "up" ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= count) return;

      // Copy the page to move using pdf-lib's page copy
      const [moved] = await pdfDoc.copyPages(pdfDoc, [idx]);
      const [target] = await pdfDoc.copyPages(pdfDoc, [targetIdx]);

      pdfDoc.removePage(Math.max(idx, targetIdx));
      pdfDoc.removePage(Math.min(idx, targetIdx));

      if (direction === "up") {
        pdfDoc.insertPage(targetIdx, moved);
        pdfDoc.insertPage(idx, target);
      } else {
        pdfDoc.insertPage(idx, target);
        pdfDoc.insertPage(targetIdx, moved);
      }

      await applyAndPreview(pdfDoc);
      setPageNumber(targetIdx + 1);
      toast.success(`Page moved ${direction}`);
    } catch {
      toast.error("Failed to move page");
    }
  }

  async function handleAddText() {
    if (!annotText.trim()) {
      toast.error("Enter some text first");
      return;
    }
    setIsApplying(true);
    try {
      const pdfDoc = await getCurrentPdfDoc();
      const page = pdfDoc.getPage(pageNumber - 1);
      const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
      const size = Math.max(6, Math.min(96, parseInt(annotFontSize, 10) || 14));

      // Convert from percentage-based (0-100 from top-left) to PDF coords (bottom-left origin)
      const pageW = page.getWidth();
      const pageH = page.getHeight();
      const xPct = Math.max(0, Math.min(100, parseFloat(annotX) || 50));
      const yPct = Math.max(0, Math.min(100, parseFloat(annotY) || 50));
      const x = (xPct / 100) * pageW;
      const y = pageH - (yPct / 100) * pageH - size;

      // Parse hex color
      const hex = annotColor.replace("#", "");
      const r = parseInt(hex.substring(0, 2), 16) / 255;
      const g = parseInt(hex.substring(2, 4), 16) / 255;
      const b = parseInt(hex.substring(4, 6), 16) / 255;

      page.drawText(annotText, { x, y, size, font, color: rgb(r, g, b) });
      await applyAndPreview(pdfDoc);
      setAnnotText("");
      toast.success("Text added to page");
    } catch (e) {
      toast.error("Failed to add text");
    } finally {
      setIsApplying(false);
    }
  }

  async function handleSaveContent() {
    if (!currentBytesRef.current) return;
    setIsSavingContent(true);
    try {
      const base64 = bytesToBase64(currentBytesRef.current);
      await updateContent.mutateAsync({ id: docId, data: { contentBase64: base64 } });
      queryClient.invalidateQueries({ queryKey: getGetDocumentQueryKey(docId) });
      queryClient.invalidateQueries({ queryKey: getListDocumentsQueryKey() });
      queryClient.invalidateQueries({ queryKey: getGetDocumentStatsQueryKey() });
      setHasEdits(false);
      toast.success("PDF saved successfully");
    } catch {
      toast.error("Failed to save PDF");
    } finally {
      setIsSavingContent(false);
    }
  }

  // ─── Metadata ───────────────────────────────────────────────────────────

  const handleSaveMeta = () => {
    updateDoc.mutate(
      { id: docId, data: { name, folderId, tags } },
      {
        onSuccess: () => {
          toast.success("Document updated");
          queryClient.invalidateQueries({ queryKey: getGetDocumentQueryKey(docId) });
          queryClient.invalidateQueries({ queryKey: getListDocumentsQueryKey() });
        },
        onError: () => toast.error("Failed to update document"),
      }
    );
  };

  const handleToggleStar = () => {
    if (!document) return;
    updateDoc.mutate(
      { id: docId, data: { starred: !document.starred } },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetDocumentQueryKey(docId) });
          queryClient.invalidateQueries({ queryKey: getListDocumentsQueryKey() });
        },
      }
    );
  };

  const handleDelete = () => {
    if (!confirm("Delete this document? This cannot be undone.")) return;
    deleteDoc.mutate(
      { id: docId },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListDocumentsQueryKey() });
          queryClient.invalidateQueries({ queryKey: getGetDocumentStatsQueryKey() });
          setLocation("/documents");
        },
        onError: () => toast.error("Failed to delete document"),
      }
    );
  };

  const addTag = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && tagInput.trim()) {
      e.preventDefault();
      if (!tags.includes(tagInput.trim())) setTags([...tags, tagInput.trim()]);
      setTagInput("");
    }
  };

  const handleDownload = () => {
    if (pdfUrl && document) {
      const a = window.document.createElement("a");
      a.href = pdfUrl;
      a.download = document.name.endsWith(".pdf") ? document.name : `${document.name}.pdf`;
      window.document.body.appendChild(a);
      a.click();
      window.document.body.removeChild(a);
    }
  };

  // ─── Render ─────────────────────────────────────────────────────────────

  if (docLoading) {
    return (
      <div className="p-6 h-full flex flex-col gap-4">
        <Skeleton className="h-10 w-1/3" />
        <div className="flex-1 flex gap-6">
          <Skeleton className="flex-1 h-full" />
          <Skeleton className="w-80 h-full" />
        </div>
      </div>
    );
  }

  if (!document) {
    return <div className="p-6 text-center mt-10 text-muted-foreground">Document not found</div>;
  }

  const totalPages = numPages ?? document.pageCount;

  return (
    <div className="flex flex-col h-full bg-background overflow-hidden">
      {/* Header */}
      <header className="border-b border-border px-4 py-3 bg-card flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <Button variant="ghost" size="icon" asChild>
            <Link href="/documents">
              <ArrowLeftIcon className="w-4 h-4" />
            </Link>
          </Button>
          <FileTextIcon className="w-4 h-4 text-primary shrink-0" />
          <h1 className="text-lg font-semibold truncate">{document.name}</h1>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {hasEdits && (
            <span className="text-xs text-amber-600 font-medium bg-amber-50 border border-amber-200 px-2 py-1 rounded">
              Unsaved edits
            </span>
          )}
          <Button variant="ghost" size="icon" onClick={handleToggleStar} data-testid="button-star">
            <StarIcon
              className={`w-4 h-4 ${document.starred ? "fill-yellow-500 text-yellow-500" : "text-muted-foreground"}`}
            />
          </Button>
          <Button variant="outline" size="sm" onClick={handleDownload} disabled={!pdfUrl} data-testid="button-download">
            <DownloadIcon className="w-4 h-4 mr-1.5" /> Download
          </Button>
        </div>
      </header>

      {/* Body */}
      <div className="flex-1 flex overflow-hidden">
        {/* PDF Viewer */}
        <div className="flex-1 overflow-auto bg-muted/30 flex flex-col items-center py-6 px-4 gap-4">
          {contentLoading ? (
            <Skeleton className="w-[600px] h-[800px] max-w-full" />
          ) : pdfUrl ? (
            <div
              className="bg-white shadow-xl shadow-black/10 ring-1 ring-black/5"
              data-testid="pdf-viewer"
            >
              <Document
                file={pdfUrl}
                onLoadSuccess={({ numPages: n }) => setNumPages(n)}
                loading={<div className="p-20 text-center text-muted-foreground">Loading PDF...</div>}
                error={<div className="p-20 text-center text-destructive">Failed to render PDF.</div>}
              >
                <Page
                  pageNumber={pageNumber}
                  renderTextLayer
                  renderAnnotationLayer
                  width={Math.min(
                    typeof window !== "undefined" ? window.innerWidth - 400 : 720,
                    760
                  )}
                />
              </Document>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center flex-1 text-muted-foreground">
              <FileTextIcon className="w-16 h-16 mb-4 opacity-20" />
              <p>No PDF content yet</p>
            </div>
          )}

          {/* Page nav */}
          {totalPages > 1 && (
            <div className="sticky bottom-4 bg-card border shadow-md rounded-full px-4 py-2 flex items-center gap-3">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
                disabled={pageNumber <= 1}
                data-testid="button-prev-page"
              >
                Prev
              </Button>
              <span className="text-sm font-medium tabular-nums">
                {pageNumber} / {totalPages}
              </span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setPageNumber((p) => Math.min(totalPages, p + 1))}
                disabled={pageNumber >= totalPages}
                data-testid="button-next-page"
              >
                Next
              </Button>
            </div>
          )}
        </div>

        {/* Right sidebar with tabs */}
        <div className="w-80 border-l border-border bg-sidebar shrink-0 flex flex-col overflow-hidden">
          <Tabs defaultValue="details" className="flex flex-col h-full">
            <TabsList className="w-full rounded-none border-b border-border shrink-0 h-10">
              <TabsTrigger value="details" className="flex-1 text-xs" data-testid="tab-details">
                Details
              </TabsTrigger>
              <TabsTrigger value="edit" className="flex-1 text-xs" data-testid="tab-edit">
                Edit PDF
              </TabsTrigger>
            </TabsList>

            {/* ── Details Tab ── */}
            <TabsContent value="details" className="flex-1 overflow-y-auto p-5 space-y-5 mt-0">
              <div className="space-y-4">
                <div>
                  <Label className="text-xs text-muted-foreground mb-1.5 block">Name</Label>
                  <Input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="bg-background"
                    data-testid="input-doc-name"
                  />
                </div>

                <div>
                  <Label className="text-xs text-muted-foreground mb-1.5 flex items-center gap-1.5">
                    <FolderIcon className="w-3.5 h-3.5" /> Folder
                  </Label>
                  <Select
                    value={folderId ? folderId.toString() : "none"}
                    onValueChange={(v) => setFolderId(v === "none" ? null : parseInt(v, 10))}
                  >
                    <SelectTrigger className="bg-background" data-testid="select-folder">
                      <SelectValue placeholder="No folder" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">No folder</SelectItem>
                      {folders?.map((f) => (
                        <SelectItem key={f.id} value={f.id.toString()}>
                          {f.name}
                        </SelectItem>
                      ))}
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
                        <button
                          className="ml-1 hover:text-destructive"
                          onClick={() => setTags(tags.filter((t) => t !== tag))}
                        >
                          &times;
                        </button>
                      </Badge>
                    ))}
                  </div>
                  <Input
                    placeholder="Add tag and press Enter"
                    value={tagInput}
                    onChange={(e) => setTagInput(e.target.value)}
                    onKeyDown={addTag}
                    className="bg-background text-sm h-8"
                    data-testid="input-tag"
                  />
                </div>
              </div>

              <Button
                className="w-full"
                onClick={handleSaveMeta}
                disabled={updateDoc.isPending}
                data-testid="button-save-meta"
              >
                {updateDoc.isPending ? (
                  <Loader2Icon className="w-4 h-4 mr-2 animate-spin" />
                ) : (
                  <SaveIcon className="w-4 h-4 mr-2" />
                )}
                Save Changes
              </Button>

              <Separator />

              <div className="space-y-1.5 text-xs text-muted-foreground">
                <div className="flex justify-between">
                  <span>Created</span>
                  <span>{new Date(document.createdAt).toLocaleDateString()}</span>
                </div>
                <div className="flex justify-between">
                  <span>Modified</span>
                  <span>{new Date(document.updatedAt).toLocaleDateString()}</span>
                </div>
                <div className="flex justify-between">
                  <span>Pages</span>
                  <span>{totalPages}</span>
                </div>
                <div className="flex justify-between">
                  <span>Size</span>
                  <span>{formatBytes(document.sizeBytes)}</span>
                </div>
              </div>

              <Separator />

              <Button
                variant="destructive"
                className="w-full"
                onClick={handleDelete}
                data-testid="button-delete"
              >
                <TrashIcon className="w-4 h-4 mr-2" /> Delete Document
              </Button>
            </TabsContent>

            {/* ── Edit PDF Tab ── */}
            <TabsContent value="edit" className="flex-1 overflow-y-auto p-5 space-y-6 mt-0">

              {/* Page management */}
              <div className="space-y-3">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
                  <FilePlusIcon className="w-3.5 h-3.5" /> Page Management
                </h4>
                <p className="text-xs text-muted-foreground">
                  Acting on page <strong>{pageNumber}</strong> of {totalPages}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-xs"
                    onClick={handleAddPage}
                    data-testid="button-add-page"
                  >
                    <PlusIcon className="w-3.5 h-3.5 mr-1" /> Add Page
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-xs"
                    onClick={handleDeletePage}
                    disabled={totalPages <= 1}
                    data-testid="button-delete-page"
                  >
                    <TrashIcon className="w-3.5 h-3.5 mr-1" /> Delete Page
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-xs"
                    onClick={() => handleMovePage("up")}
                    disabled={pageNumber <= 1}
                    data-testid="button-move-page-up"
                  >
                    <ChevronUpIcon className="w-3.5 h-3.5 mr-1" /> Move Up
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-xs"
                    onClick={() => handleMovePage("down")}
                    disabled={pageNumber >= totalPages}
                    data-testid="button-move-page-down"
                  >
                    <ChevronDownIcon className="w-3.5 h-3.5 mr-1" /> Move Down
                  </Button>
                </div>
              </div>

              <Separator />

              {/* Add text */}
              <div className="space-y-3">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
                  <TypeIcon className="w-3.5 h-3.5" /> Add Text
                </h4>
                <p className="text-xs text-muted-foreground">
                  Text will be added to page {pageNumber}.
                </p>

                <div>
                  <Label className="text-xs text-muted-foreground mb-1 block">Text</Label>
                  <Textarea
                    placeholder="Enter text to add..."
                    value={annotText}
                    onChange={(e) => setAnnotText(e.target.value)}
                    rows={3}
                    className="bg-background text-sm resize-none"
                    data-testid="input-annot-text"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label className="text-xs text-muted-foreground mb-1 block">Font size</Label>
                    <Input
                      type="number"
                      min="6"
                      max="96"
                      value={annotFontSize}
                      onChange={(e) => setAnnotFontSize(e.target.value)}
                      className="bg-background text-sm h-8"
                      data-testid="input-font-size"
                    />
                  </div>
                  <div>
                    <Label className="text-xs text-muted-foreground mb-1 block">Color</Label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={annotColor}
                        onChange={(e) => setAnnotColor(e.target.value)}
                        className="h-8 w-10 rounded border border-input cursor-pointer"
                        data-testid="input-annot-color"
                      />
                      <span className="text-xs text-muted-foreground font-mono">{annotColor}</span>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label className="text-xs text-muted-foreground mb-1 block">
                      X position <span className="text-muted-foreground/60">(0–100%)</span>
                    </Label>
                    <Input
                      type="number"
                      min="0"
                      max="100"
                      value={annotX}
                      onChange={(e) => setAnnotX(e.target.value)}
                      className="bg-background text-sm h-8"
                      data-testid="input-annot-x"
                    />
                  </div>
                  <div>
                    <Label className="text-xs text-muted-foreground mb-1 block">
                      Y position <span className="text-muted-foreground/60">(0=top)</span>
                    </Label>
                    <Input
                      type="number"
                      min="0"
                      max="100"
                      value={annotY}
                      onChange={(e) => setAnnotY(e.target.value)}
                      className="bg-background text-sm h-8"
                      data-testid="input-annot-y"
                    />
                  </div>
                </div>

                {/* Quick position presets */}
                <div>
                  <Label className="text-xs text-muted-foreground mb-1.5 block">Quick position</Label>
                  <div className="grid grid-cols-3 gap-1">
                    {[
                      { label: "TL", x: "5", y: "5" },
                      { label: "TC", x: "35", y: "5" },
                      { label: "TR", x: "65", y: "5" },
                      { label: "ML", x: "5", y: "45" },
                      { label: "MC", x: "35", y: "45" },
                      { label: "MR", x: "65", y: "45" },
                      { label: "BL", x: "5", y: "85" },
                      { label: "BC", x: "35", y: "85" },
                      { label: "BR", x: "65", y: "85" },
                    ].map(({ label, x, y }) => (
                      <Button
                        key={label}
                        variant={annotX === x && annotY === y ? "default" : "outline"}
                        size="sm"
                        className="h-7 text-xs font-mono"
                        onClick={() => { setAnnotX(x); setAnnotY(y); }}
                        data-testid={`button-preset-${label.toLowerCase()}`}
                      >
                        {label}
                      </Button>
                    ))}
                  </div>
                </div>

                <Button
                  className="w-full"
                  onClick={handleAddText}
                  disabled={isApplying || !annotText.trim()}
                  data-testid="button-apply-text"
                >
                  {isApplying ? (
                    <Loader2Icon className="w-4 h-4 mr-2 animate-spin" />
                  ) : (
                    <TypeIcon className="w-4 h-4 mr-2" />
                  )}
                  Apply Text to Page
                </Button>
              </div>

              <Separator />

              {/* Save to server */}
              <div className="space-y-2">
                <Button
                  className="w-full"
                  onClick={handleSaveContent}
                  disabled={!hasEdits || isSavingContent}
                  data-testid="button-save-content"
                >
                  {isSavingContent ? (
                    <Loader2Icon className="w-4 h-4 mr-2 animate-spin" />
                  ) : (
                    <SaveIcon className="w-4 h-4 mr-2" />
                  )}
                  {hasEdits ? "Save PDF to Server" : "No changes yet"}
                </Button>
                <p className="text-xs text-center text-muted-foreground">
                  Edits are previewed instantly. Save when you're done.
                </p>
              </div>
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </div>
  );
}
