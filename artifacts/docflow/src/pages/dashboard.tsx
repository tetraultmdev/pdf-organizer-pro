import React from "react";
import { useGetDocumentStats, useGetRecentDocuments } from "@workspace/api-client-react";
import { FileTextIcon, FolderIcon, StarIcon, HardDriveIcon, ClockIcon } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Link } from "wouter";
import { formatDistanceToNow } from "date-fns";

function formatBytes(bytes: number, decimals = 2) {
  if (!+bytes) return '0 Bytes';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB', 'ZB', 'YB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
}

export default function DashboardPage() {
  const { data: stats, isLoading: statsLoading } = useGetDocumentStats();
  const { data: recentDocs, isLoading: recentLoading } = useGetRecentDocuments();

  return (
    <div className="flex-1 overflow-y-auto p-6 md:p-8 space-y-8 bg-background">
      <div>
        <h1 className="text-3xl font-serif font-bold text-foreground mb-2">Overview</h1>
        <p className="text-muted-foreground">Your document library at a glance.</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard 
          title="Total Documents" 
          value={stats?.totalDocuments} 
          icon={<FileTextIcon className="w-5 h-5 text-primary" />} 
          loading={statsLoading} 
        />
        <StatCard 
          title="Storage Used" 
          value={stats ? formatBytes(stats.totalSizeBytes) : undefined} 
          icon={<HardDriveIcon className="w-5 h-5 text-primary" />} 
          loading={statsLoading} 
        />
        <StatCard 
          title="Starred" 
          value={stats?.starredCount} 
          icon={<StarIcon className="w-5 h-5 text-yellow-500 fill-current" />} 
          loading={statsLoading} 
        />
        <StatCard 
          title="Folders" 
          value={stats?.foldersCount} 
          icon={<FolderIcon className="w-5 h-5 text-primary" />} 
          loading={statsLoading} 
        />
      </div>

      <div>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xl font-serif font-semibold">Recent Documents</h2>
          <Link href="/documents">
            <span className="text-sm font-medium text-primary hover:underline cursor-pointer">View all</span>
          </Link>
        </div>

        {recentLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {[...Array(3)].map((_, i) => (
              <Skeleton key={i} className="h-32 w-full rounded-lg" />
            ))}
          </div>
        ) : recentDocs && recentDocs.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {recentDocs.map(doc => (
              <Link key={doc.id} href={`/documents/${doc.id}`}>
                <div className="group block h-full cursor-pointer">
                  <Card className="h-full transition-shadow hover:shadow-md hover:border-primary/50">
                    <CardHeader className="p-4 pb-2">
                      <div className="flex justify-between items-start gap-2">
                        <CardTitle className="text-base line-clamp-1 group-hover:text-primary transition-colors">
                          {doc.name}
                        </CardTitle>
                        {doc.starred && <StarIcon className="w-4 h-4 text-yellow-500 fill-current shrink-0" />}
                      </div>
                      <CardDescription className="text-xs flex items-center gap-1 mt-1">
                        <ClockIcon className="w-3 h-3" />
                        {formatDistanceToNow(new Date(doc.updatedAt), { addSuffix: true })}
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="p-4 pt-2">
                      <div className="flex items-center gap-2 text-xs text-muted-foreground mt-2">
                        <span className="bg-secondary px-2 py-0.5 rounded-full">{doc.pageCount} pages</span>
                        <span className="bg-secondary px-2 py-0.5 rounded-full">{formatBytes(doc.sizeBytes)}</span>
                      </div>
                    </CardContent>
                  </Card>
                </div>
              </Link>
            ))}
          </div>
        ) : (
          <div className="text-center py-12 border rounded-lg bg-card/50">
            <FileTextIcon className="w-12 h-12 text-muted-foreground/30 mx-auto mb-3" />
            <p className="text-muted-foreground">No recent documents found.</p>
            <Link href="/upload">
              <span className="text-sm text-primary hover:underline cursor-pointer mt-2 inline-block">Upload your first PDF</span>
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}

function StatCard({ title, value, icon, loading }: { title: string, value?: number | string, icon: React.ReactNode, loading: boolean }) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">{title}</CardTitle>
        {icon}
      </CardHeader>
      <CardContent>
        {loading ? (
          <Skeleton className="h-8 w-20" />
        ) : (
          <div className="text-2xl font-bold">{value}</div>
        )}
      </CardContent>
    </Card>
  );
}
