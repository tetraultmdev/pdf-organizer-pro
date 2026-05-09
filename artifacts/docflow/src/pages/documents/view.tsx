import React, { useState, useEffect, useRef } from "react";
import { useParams, Link, useLocation } from "wouter";
import { 
  useGetDocument, 
  useGetDocumentContent, 
  useUpdateDocument, 
  useListFolders,
  getGetDocumentQueryKey,
  getListDocumentsQueryKey,
  getGetDocumentStatsQueryKey,
  useDeleteDocument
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
  SaveIcon
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";

import 'react-pdf/dist/esm/Page/AnnotationLayer.css';
import 'react-pdf/dist/esm/Page/TextLayer.css';

pdfjs.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjs.version}/pdf.worker.min.mjs`;

function formatBytes(bytes: number, decimals = 2) {
  if (!bytes) return "0 Bytes";
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ["Bytes", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + " " + sizes[i];
}

export default function DocumentViewPage() {
  const { id } = useParams<{ id: string }>();
  const docId = parseInt(id, 10);
  const [, setLocation] = useLocation();

  const { data: document, isLoading: docLoading } = useGetDocument(docId, {
    query: { enabled: !!docId, queryKey: getGetDocumentQueryKey(docId) }
  });

  const { data: content, isLoading: contentLoading } = useGetDocumentContent(docId, {
    query: { enabled: !!docId, queryKey: ['/api/documents', docId, 'content'] } // Assuming helper might not exist or be different
  });

  const { data: folders } = useListFolders();
  const updateDoc = useUpdateDocument();
  const deleteDoc = useDeleteDocument();
  const queryClient = useQueryClient();

  const [numPages, setNumPages] = useState<number | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);

  // Form states
  const [name, setName] = useState("");
  const [folderId, setFolderId] = useState<number | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState("");

  const initializedForId = useRef<number | null>(null);

  useEffect(() => {
    if (document && initializedForId.current !== document.id) {
      initializedForId.current = document.id;
      setName(document.name);
      setFolderId(document.folderId ?? null);
      setTags(document.tags || []);
    }
  }, [document]);

  useEffect(() => {
    if (content?.contentBase64) {
      const byteCharacters = atob(content.contentBase64.split(',')[1] || content.contentBase64);
      const byteNumbers = new Array(byteCharacters.length);
      for (let i = 0; i < byteCharacters.length; i++) {
        byteNumbers[i] = byteCharacters.charCodeAt(i);
      }
      const byteArray = new Uint8Array(byteNumbers);
      const blob = new Blob([byteArray], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      setPdfUrl(url);
      
      return () => {
        URL.revokeObjectURL(url);
      };
    }
  }, [content]);

  const onDocumentLoadSuccess = ({ numPages }: { numPages: number }) => {
    setNumPages(numPages);
  };

  const handleSave = () => {
    updateDoc.mutate({
      id: docId,
      data: {
        name,
        folderId,
        tags
      }
    }, {
      onSuccess: () => {
        toast.success("Document updated");
        queryClient.invalidateQueries({ queryKey: getGetDocumentQueryKey(docId) });
        queryClient.invalidateQueries({ queryKey: getListDocumentsQueryKey() });
      },
      onError: () => toast.error("Failed to update document")
    });
  };

  const handleToggleStar = () => {
    if (!document) return;
    updateDoc.mutate({
      id: docId,
      data: { starred: !document.starred }
    }, {
      onSuccess: () => {
        toast.success(document.starred ? "Removed from starred" : "Added to starred");
        queryClient.invalidateQueries({ queryKey: getGetDocumentQueryKey(docId) });
        queryClient.invalidateQueries({ queryKey: getListDocumentsQueryKey() });
      }
    });
  };

  const handleDelete = () => {
    if (confirm("Are you sure you want to delete this document?")) {
      deleteDoc.mutate({ id: docId }, {
        onSuccess: () => {
          toast.success("Document deleted");
          queryClient.invalidateQueries({ queryKey: getListDocumentsQueryKey() });
          queryClient.invalidateQueries({ queryKey: getGetDocumentStatsQueryKey() });
          setLocation("/documents");
        },
        onError: () => toast.error("Failed to delete document")
      });
    }
  };

  const addTag = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && tagInput.trim()) {
      e.preventDefault();
      if (!tags.includes(tagInput.trim())) {
        setTags([...tags, tagInput.trim()]);
      }
      setTagInput("");
    }
  };

  const removeTag = (tagToRemove: string) => {
    setTags(tags.filter(t => t !== tagToRemove));
  };

  const handleDownload = () => {
    if (pdfUrl && document) {
      const a = window.document.createElement('a');
      a.href = pdfUrl;
      a.download = document.name.endsWith('.pdf') ? document.name : `${document.name}.pdf`;
      window.document.body.appendChild(a);
      a.click();
      window.document.body.removeChild(a);
    }
  };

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
    return <div className="p-6 text-center mt-10">Document not found</div>;
  }

  return (
    <div className="flex flex-col h-full bg-background overflow-hidden">
      {/* Header */}
      <header className="border-b border-border p-4 bg-card flex items-center justify-between shrink-0">
        <div className="flex items-center gap-4">
          <Button variant="ghost" size="icon" asChild>
            <Link href="/documents"><ArrowLeftIcon className="w-4 h-4" /></Link>
          </Button>
          <div className="flex items-center gap-2">
            <FileTextIcon className="w-5 h-5 text-primary" />
            <h1 className="text-xl font-serif font-bold truncate max-w-md">{document.name}</h1>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="icon" onClick={handleToggleStar}>
            <StarIcon className={`w-5 h-5 ${document.starred ? 'fill-yellow-500 text-yellow-500' : 'text-muted-foreground'}`} />
          </Button>
          <Button variant="outline" size="sm" onClick={handleDownload} disabled={!pdfUrl}>
            <DownloadIcon className="w-4 h-4 mr-2" /> Download
          </Button>
          <Button variant="default" size="sm" onClick={handleSave}>
            <SaveIcon className="w-4 h-4 mr-2" /> Save Changes
          </Button>
        </div>
      </header>

      {/* Main split view */}
      <div className="flex-1 flex overflow-hidden">
        {/* PDF Viewer */}
        <div className="flex-1 overflow-auto bg-muted/30 p-4 flex justify-center">
          <div className="max-w-full">
            {contentLoading ? (
              <div className="flex flex-col items-center justify-center h-full text-muted-foreground">
                <Skeleton className="w-[600px] h-[800px] max-w-full" />
              </div>
            ) : pdfUrl ? (
              <div className="bg-white shadow-xl shadow-black/5 ring-1 ring-border border border-border mx-auto inline-block">
                <Document
                  file={pdfUrl}
                  onLoadSuccess={onDocumentLoadSuccess}
                  loading={<div className="p-20 text-center text-muted-foreground">Loading PDF...</div>}
                  error={<div className="p-20 text-center text-destructive">Failed to load PDF.</div>}
                >
                  <Page 
                    pageNumber={pageNumber} 
                    renderTextLayer={true} 
                    renderAnnotationLayer={true}
                    className="max-w-full"
                    width={typeof window !== 'undefined' ? Math.min(window.innerWidth - 380, 800) : 800}
                  />
                </Document>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center h-full text-muted-foreground">
                <FileTextIcon className="w-16 h-16 mb-4 opacity-20" />
                <p>No content available</p>
              </div>
            )}
            
            {numPages && numPages > 1 && (
              <div className="fixed bottom-6 left-1/2 -translate-x-1/2 bg-card border shadow-lg rounded-full px-4 py-2 flex items-center gap-4">
                <Button 
                  variant="ghost" 
                  size="sm" 
                  onClick={() => setPageNumber(p => Math.max(1, p - 1))}
                  disabled={pageNumber <= 1}
                >
                  Prev
                </Button>
                <span className="text-sm font-medium">Page {pageNumber} of {numPages}</span>
                <Button 
                  variant="ghost" 
                  size="sm" 
                  onClick={() => setPageNumber(p => Math.min(numPages, p + 1))}
                  disabled={pageNumber >= numPages}
                >
                  Next
                </Button>
              </div>
            )}
          </div>
        </div>

        {/* Sidebar Metadata */}
        <div className="w-80 border-l border-border bg-sidebar overflow-y-auto shrink-0 p-6 flex flex-col gap-6">
          <div>
            <h3 className="text-sm font-semibold text-sidebar-foreground mb-3 flex items-center gap-2 uppercase tracking-wider">
              Document Details
            </h3>
            <div className="space-y-4">
              <div>
                <label className="text-xs text-muted-foreground mb-1.5 block">Name</label>
                <Input 
                  value={name} 
                  onChange={e => setName(e.target.value)} 
                  className="bg-card"
                />
              </div>
              
              <div>
                <label className="text-xs text-muted-foreground mb-1.5 block flex items-center gap-1.5">
                  <FolderIcon className="w-3.5 h-3.5" /> Folder
                </label>
                <Select 
                  value={folderId ? folderId.toString() : "none"} 
                  onValueChange={v => setFolderId(v === "none" ? null : parseInt(v, 10))}
                >
                  <SelectTrigger className="bg-card">
                    <SelectValue placeholder="No folder" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No folder</SelectItem>
                    {folders?.map(f => (
                      <SelectItem key={f.id} value={f.id.toString()}>{f.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <label className="text-xs text-muted-foreground mb-1.5 block flex items-center gap-1.5">
                  <TagsIcon className="w-3.5 h-3.5" /> Tags
                </label>
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-1.5">
                    {tags.map(tag => (
                      <Badge key={tag} variant="secondary" className="pr-1 font-normal">
                        {tag}
                        <button 
                          className="ml-1 hover:bg-muted rounded-full p-0.5" 
                          onClick={() => removeTag(tag)}
                        >
                          &times;
                        </button>
                      </Badge>
                    ))}
                  </div>
                  <Input 
                    placeholder="Add a tag and press Enter..." 
                    value={tagInput}
                    onChange={e => setTagInput(e.target.value)}
                    onKeyDown={addTag}
                    className="bg-card text-sm h-8"
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="border-t border-border pt-6 mt-auto">
            <div className="space-y-2 text-xs text-muted-foreground mb-6">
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
                <span>{document.pageCount}</span>
              </div>
              <div className="flex justify-between">
                <span>Size</span>
                <span>{formatBytes(document.sizeBytes)}</span>
              </div>
            </div>

            <Button variant="destructive" className="w-full" onClick={handleDelete}>
              <TrashIcon className="w-4 h-4 mr-2" /> Delete Document
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
