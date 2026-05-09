import React, { useState } from "react";
import { Link } from "wouter";
import { useListDocuments, useListFolders, useDeleteDocument, useUpdateDocument, getListDocumentsQueryKey, getGetDocumentStatsQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { SearchIcon, FolderIcon, FileTextIcon, StarIcon, MoreVerticalIcon, TrashIcon, EditIcon, FilterIcon } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDistanceToNow } from "date-fns";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";

function formatBytes(bytes: number, decimals = 2) {
  if (!+bytes) return '0 Bytes';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB', 'ZB', 'YB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
}

export default function DocumentsPage() {
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [selectedFolder, setSelectedFolder] = useState<number | null>(null);
  const [showStarred, setShowStarred] = useState<boolean>(false);
  
  React.useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const { data: documents, isLoading: docsLoading } = useListDocuments({
    search: debouncedSearch || undefined,
    folderId: selectedFolder ?? undefined,
    starred: showStarred ? true : undefined,
  });

  const { data: folders, isLoading: foldersLoading } = useListFolders();

  const queryClient = useQueryClient();
  const deleteDoc = useDeleteDocument();
  const updateDoc = useUpdateDocument();

  const handleToggleStar = (id: number, currentStarred: boolean) => {
    updateDoc.mutate({ id, data: { starred: !currentStarred } }, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getListDocumentsQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetDocumentStatsQueryKey() });
        toast.success(currentStarred ? "Removed from starred" : "Added to starred");
      },
      onError: () => toast.error("Failed to update document")
    });
  };

  const handleDelete = (id: number) => {
    if (confirm("Are you sure you want to delete this document?")) {
      deleteDoc.mutate({ id }, {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListDocumentsQueryKey() });
          queryClient.invalidateQueries({ queryKey: getGetDocumentStatsQueryKey() });
          toast.success("Document deleted");
        },
        onError: () => toast.error("Failed to delete document")
      });
    }
  };

  return (
    <div className="flex h-full w-full overflow-hidden bg-background">
      {/* Filters Sidebar */}
      <div className="w-64 border-r border-border bg-sidebar/50 hidden md:flex flex-col">
        <div className="p-4 border-b border-border">
          <h2 className="font-serif font-semibold text-lg flex items-center gap-2">
            <FilterIcon className="w-4 h-4" /> Filters
          </h2>
        </div>
        <div className="p-2 flex-1 overflow-y-auto space-y-4">
          <div className="space-y-1">
            <Button
              variant={!selectedFolder && !showStarred ? "secondary" : "ghost"}
              className="w-full justify-start text-sm h-8"
              onClick={() => { setSelectedFolder(null); setShowStarred(false); }}
            >
              <FileTextIcon className="w-4 h-4 mr-2" /> All Documents
            </Button>
            <Button
              variant={showStarred ? "secondary" : "ghost"}
              className="w-full justify-start text-sm h-8"
              onClick={() => { setSelectedFolder(null); setShowStarred(true); }}
            >
              <StarIcon className="w-4 h-4 mr-2" /> Starred
            </Button>
          </div>

          <div>
            <div className="px-2 pb-1 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              Folders
            </div>
            <div className="space-y-1">
              {foldersLoading ? (
                Array(3).fill(0).map((_, i) => <Skeleton key={i} className="h-8 w-full rounded" />)
              ) : folders?.map(folder => (
                <Button
                  key={folder.id}
                  variant={selectedFolder === folder.id ? "secondary" : "ghost"}
                  className="w-full justify-start text-sm h-8"
                  onClick={() => { setSelectedFolder(folder.id); setShowStarred(false); }}
                >
                  <FolderIcon className="w-4 h-4 mr-2" /> {folder.name}
                </Button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 flex flex-col h-full overflow-hidden">
        <div className="p-4 border-b border-border flex items-center gap-4 bg-card/50 backdrop-blur sticky top-0 z-10">
          <div className="relative flex-1 max-w-md">
            <SearchIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input 
              placeholder="Search documents..." 
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="pl-9 h-9"
            />
          </div>
          <Button asChild size="sm">
            <Link href="/upload">Upload PDF</Link>
          </Button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 md:p-6">
          <div className="mb-4 flex items-center justify-between">
            <h1 className="text-2xl font-serif font-bold">
              {showStarred ? "Starred Documents" : selectedFolder ? folders?.find(f => f.id === selectedFolder)?.name || "Folder" : "All Documents"}
            </h1>
            <span className="text-sm text-muted-foreground">
              {documents?.length || 0} items
            </span>
          </div>

          {docsLoading ? (
            <div className="space-y-2">
              {Array(5).fill(0).map((_, i) => (
                <Skeleton key={i} className="h-16 w-full rounded-lg" />
              ))}
            </div>
          ) : documents && documents.length > 0 ? (
            <div className="grid gap-2">
              {documents.map(doc => (
                <div key={doc.id} className="flex items-center justify-between p-3 rounded-lg border bg-card hover:border-primary/50 transition-colors group">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <FileTextIcon className="w-8 h-8 text-primary/70 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <Link href={`/documents/${doc.id}`}>
                        <span className="text-sm font-medium hover:underline hover:text-primary cursor-pointer truncate block">
                          {doc.name}
                        </span>
                      </Link>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-xs text-muted-foreground">
                        <span>{formatBytes(doc.sizeBytes)}</span>
                        <span>&bull;</span>
                        <span>{doc.pageCount} pages</span>
                        <span>&bull;</span>
                        <span>Modified {formatDistanceToNow(new Date(doc.updatedAt), { addSuffix: true })}</span>
                        {doc.folderId && (
                          <>
                            <span>&bull;</span>
                            <span className="flex items-center gap-1">
                              <FolderIcon className="w-3 h-3" />
                              {folders?.find(f => f.id === doc.folderId)?.name || 'Unknown'}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                  
                  <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      className="h-8 w-8"
                      onClick={() => handleToggleStar(doc.id, doc.starred)}
                    >
                      <StarIcon className={`w-4 h-4 ${doc.starred ? 'fill-yellow-500 text-yellow-500' : 'text-muted-foreground'}`} />
                    </Button>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground">
                          <MoreVerticalIcon className="w-4 h-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem asChild>
                          <Link href={`/documents/${doc.id}`} className="cursor-pointer">
                            <EditIcon className="w-4 h-4 mr-2" /> View & Edit
                          </Link>
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => handleToggleStar(doc.id, doc.starred)}>
                          <StarIcon className="w-4 h-4 mr-2" /> {doc.starred ? 'Unstar' : 'Star'}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem className="text-destructive focus:bg-destructive/10" onClick={() => handleDelete(doc.id)}>
                          <TrashIcon className="w-4 h-4 mr-2" /> Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-center py-16 px-4 border border-dashed rounded-lg bg-card/30">
              <FileTextIcon className="w-12 h-12 text-muted-foreground/30 mx-auto mb-4" />
              <h3 className="text-lg font-medium text-foreground mb-1">No documents found</h3>
              <p className="text-sm text-muted-foreground max-w-sm mx-auto mb-4">
                {search ? "No documents match your search." : "This folder is empty."}
              </p>
              {!search && (
                <Button asChild>
                  <Link href="/upload">Upload Document</Link>
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
