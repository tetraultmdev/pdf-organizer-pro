import React, { useCallback, useState } from "react";
import { useDropzone } from "react-dropzone";
import { useCreateDocument, useListFolders } from "@workspace/api-client-react";
import { useLocation } from "wouter";
import { UploadCloudIcon, FileTextIcon, Loader2Icon, FolderIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent } from "@/components/ui/card";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

export default function UploadPage() {
  const [, setLocation] = useLocation();
  const createDocument = useCreateDocument();
  const { data: folders } = useListFolders();
  
  const [isUploading, setIsUploading] = useState(false);
  const [selectedFolder, setSelectedFolder] = useState<number | null>(null);

  const onDrop = useCallback((acceptedFiles: File[]) => {
    const file = acceptedFiles[0];
    if (!file) return;

    if (file.type !== 'application/pdf') {
      toast.error("Only PDF files are supported");
      return;
    }

    setIsUploading(true);

    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const base64String = reader.result as string;
        // The result includes the data URL prefix e.g., "data:application/pdf;base64,..."
        // Our API input specifies contentBase64. It usually expects the full data URI or raw base64.
        // We'll pass the full string, assuming API handles it.
        
        await createDocument.mutateAsync({
          data: {
            name: file.name.replace(/\.[^/.]+$/, ""), // remove extension
            folderId: selectedFolder,
            contentBase64: base64String
          }
        });
        
        toast.success("Document uploaded successfully");
        setLocation("/documents");
      } catch (error) {
        toast.error("Failed to upload document");
        setIsUploading(false);
      }
    };
    reader.onerror = () => {
      toast.error("Failed to read file");
      setIsUploading(false);
    };
    
    reader.readAsDataURL(file);
  }, [createDocument, setLocation, selectedFolder]);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({ 
    onDrop,
    accept: {
      'application/pdf': ['.pdf']
    },
    maxFiles: 1,
    disabled: isUploading
  });

  const handleCreateBlank = () => {
    setIsUploading(true);
    createDocument.mutate({
      data: {
        name: "Untitled Document",
        folderId: selectedFolder,
      }
    }, {
      onSuccess: (doc) => {
        toast.success("Blank document created");
        setLocation(`/documents/${doc.id}`);
      },
      onError: () => {
        toast.error("Failed to create document");
        setIsUploading(false);
      }
    });
  };

  return (
    <div className="flex-1 overflow-y-auto p-6 md:p-8 bg-background flex flex-col items-center justify-center min-h-full">
      <div className="max-w-2xl w-full space-y-8">
        <div className="text-center space-y-2">
          <h1 className="text-3xl font-serif font-bold text-foreground">Add Document</h1>
          <p className="text-muted-foreground">Upload an existing PDF or create a new blank document.</p>
        </div>

        <Card className="border-2">
          <CardContent className="p-6 space-y-6">
            <div className="flex items-center justify-between border-b pb-6">
              <div className="space-y-1">
                <label className="text-sm font-medium">Destination Folder</label>
                <p className="text-xs text-muted-foreground">Where should this document be saved?</p>
              </div>
              <Select 
                value={selectedFolder ? selectedFolder.toString() : "none"} 
                onValueChange={v => setSelectedFolder(v === "none" ? null : parseInt(v, 10))}
                disabled={isUploading}
              >
                <SelectTrigger className="w-[200px]">
                  <SelectValue placeholder="Root (No folder)" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Root (No folder)</SelectItem>
                  {folders?.map(f => (
                    <SelectItem key={f.id} value={f.id.toString()}>{f.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div 
              {...getRootProps()} 
              className={cn(
                "border-2 border-dashed rounded-xl p-12 text-center cursor-pointer transition-colors duration-200 flex flex-col items-center justify-center gap-4",
                isDragActive ? "border-primary bg-primary/5" : "border-border hover:border-primary/50 hover:bg-card/50",
                isUploading && "opacity-50 cursor-not-allowed"
              )}
            >
              <input {...getInputProps()} />
              <div className="bg-primary/10 p-4 rounded-full text-primary">
                {isUploading ? (
                  <Loader2Icon className="w-8 h-8 animate-spin" />
                ) : (
                  <UploadCloudIcon className="w-8 h-8" />
                )}
              </div>
              <div>
                <p className="text-lg font-medium text-foreground">
                  {isDragActive ? "Drop the PDF here" : "Drag & drop a PDF"}
                </p>
                <p className="text-sm text-muted-foreground mt-1">
                  or click to select a file from your computer
                </p>
              </div>
            </div>

            <div className="relative">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-border" />
              </div>
              <div className="relative flex justify-center text-xs uppercase">
                <span className="bg-card px-2 text-muted-foreground">Or</span>
              </div>
            </div>

            <Button 
              variant="outline" 
              className="w-full h-12 text-base" 
              onClick={handleCreateBlank}
              disabled={isUploading}
            >
              <FileTextIcon className="w-5 h-5 mr-2" />
              Create Blank Document
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
