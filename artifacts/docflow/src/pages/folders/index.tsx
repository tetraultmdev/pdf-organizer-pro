import React, { useState } from "react";
import { 
  useListFolders, 
  useCreateFolder, 
  useUpdateFolder, 
  useDeleteFolder,
  useListDocuments,
  getListFoldersQueryKey,
  getGetDocumentStatsQueryKey
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { FolderIcon, FolderPlusIcon, MoreVerticalIcon, Edit2Icon, TrashIcon, FileIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import { Link } from "wouter";

export default function FoldersPage() {
  const { data: folders, isLoading } = useListFolders();
  const createFolder = useCreateFolder();
  const updateFolder = useUpdateFolder();
  const deleteFolder = useDeleteFolder();
  const queryClient = useQueryClient();

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editingFolder, setEditingFolder] = useState<{ id: number, name: string } | null>(null);
  const [newFolderName, setNewFolderName] = useState("");

  const handleCreate = () => {
    if (!newFolderName.trim()) return;
    createFolder.mutate({ data: { name: newFolderName.trim() } }, {
      onSuccess: () => {
        toast.success("Folder created");
        setIsCreateOpen(false);
        setNewFolderName("");
        queryClient.invalidateQueries({ queryKey: getListFoldersQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetDocumentStatsQueryKey() });
      },
      onError: () => toast.error("Failed to create folder")
    });
  };

  const handleEdit = () => {
    if (!editingFolder || !editingFolder.name.trim()) return;
    updateFolder.mutate({ id: editingFolder.id, data: { name: editingFolder.name.trim() } }, {
      onSuccess: () => {
        toast.success("Folder renamed");
        setIsEditOpen(false);
        setEditingFolder(null);
        queryClient.invalidateQueries({ queryKey: getListFoldersQueryKey() });
      },
      onError: () => toast.error("Failed to rename folder")
    });
  };

  const handleDelete = (id: number) => {
    if (confirm("Are you sure you want to delete this folder? Documents inside will not be deleted, but will be moved to the root.")) {
      deleteFolder.mutate({ id }, {
        onSuccess: () => {
          toast.success("Folder deleted");
          queryClient.invalidateQueries({ queryKey: getListFoldersQueryKey() });
          queryClient.invalidateQueries({ queryKey: getGetDocumentStatsQueryKey() });
        },
        onError: () => toast.error("Failed to delete folder")
      });
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-6 md:p-8 bg-background">
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-3xl font-serif font-bold text-foreground">Folders</h1>
          <p className="text-muted-foreground mt-1">Organize your documents</p>
        </div>
        <Button onClick={() => setIsCreateOpen(true)}>
          <FolderPlusIcon className="w-4 h-4 mr-2" /> New Folder
        </Button>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {Array(8).fill(0).map((_, i) => <Skeleton key={i} className="h-32 w-full rounded-xl" />)}
        </div>
      ) : folders && folders.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {folders.map(folder => (
            <Card key={folder.id} className="group hover:border-primary/50 transition-colors">
              <CardHeader className="p-5 pb-3">
                <div className="flex items-start justify-between">
                  <div className="bg-secondary p-3 rounded-lg text-primary">
                    <FolderIcon className="w-6 h-6 fill-current opacity-20" />
                  </div>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity">
                        <MoreVerticalIcon className="w-4 h-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => {
                        setEditingFolder({ id: folder.id, name: folder.name });
                        setIsEditOpen(true);
                      }}>
                        <Edit2Icon className="w-4 h-4 mr-2" /> Rename
                      </DropdownMenuItem>
                      <DropdownMenuItem className="text-destructive focus:bg-destructive/10" onClick={() => handleDelete(folder.id)}>
                        <TrashIcon className="w-4 h-4 mr-2" /> Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
                <CardTitle className="text-lg font-medium mt-3 truncate" title={folder.name}>
                  {folder.name}
                </CardTitle>
              </CardHeader>
              <CardContent className="p-5 pt-0">
                <div className="flex items-center justify-between text-sm text-muted-foreground">
                  <span className="flex items-center gap-1">
                    <FileIcon className="w-3.5 h-3.5" />
                    {folder.documentCount || 0} docs
                  </span>
                  <Link href={`/documents?folder=${folder.id}`}>
                    <span className="text-primary font-medium hover:underline cursor-pointer">View</span>
                  </Link>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <div className="text-center py-20 border border-dashed rounded-xl bg-card/30">
          <FolderIcon className="w-16 h-16 text-muted-foreground/30 mx-auto mb-4" />
          <h3 className="text-lg font-medium text-foreground mb-1">No folders yet</h3>
          <p className="text-sm text-muted-foreground max-w-sm mx-auto mb-6">
            Create folders to organize your documents and keep your library tidy.
          </p>
          <Button onClick={() => setIsCreateOpen(true)} variant="outline">
            Create your first folder
          </Button>
        </div>
      )}

      {/* Create Modal */}
      <Dialog open={isCreateOpen} onOpenChange={setIsCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Folder</DialogTitle>
          </DialogHeader>
          <div className="py-4">
            <Input 
              placeholder="Folder name" 
              value={newFolderName}
              onChange={e => setNewFolderName(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleCreate()}
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setIsCreateOpen(false)}>Cancel</Button>
            <Button onClick={handleCreate} disabled={!newFolderName.trim() || createFolder.isPending}>
              Create
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Modal */}
      <Dialog open={isEditOpen} onOpenChange={setIsEditOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rename Folder</DialogTitle>
          </DialogHeader>
          <div className="py-4">
            <Input 
              placeholder="Folder name" 
              value={editingFolder?.name || ""}
              onChange={e => setEditingFolder(prev => prev ? { ...prev, name: e.target.value } : null)}
              onKeyDown={e => e.key === 'Enter' && handleEdit()}
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setIsEditOpen(false)}>Cancel</Button>
            <Button onClick={handleEdit} disabled={!editingFolder?.name.trim() || updateFolder.isPending}>
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
