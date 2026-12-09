
"use client";

import { trackFeature } from "@/lib/usage";
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { getBusinessReport } from '@/app/reports/actions';
import { sanitizeReportHtml } from '@/components/reports/sanitize-report-html';
import { FileText, History, Loader2 } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { Skeleton } from '../ui/skeleton';
import { useTranslation } from '@/hooks/use-translation';
import { useAuth } from '@/context/auth-context';
import { OnlineOnly } from '@/components/offline/online-only';

export function ReportsPageClient() {
    const [report, setReport] = useState<string | null>(null);
    const [isLoading, setIsLoading] = useState(false);
    const { toast } = useToast();
    const { t, language } = useTranslation();
    const { user } = useAuth();

    /*
     * The report is model-written HTML built partly from product names, which
     * any CASHIER can set — so it is untrusted input on its way into
     * `dangerouslySetInnerHTML` in the owner's session. The action sanitises
     * before saving; this sanitises again at the render site, because that is
     * the line of defence that also covers rows saved before the fix.
     * See sanitize-report-html.ts.
     */
    const safeReportHtml = useMemo(() => sanitizeReportHtml(report), [report]);

    const handleGenerateReport = async () => {
        if (!user) return toast({ variant: 'destructive', title: 'Authentication Error' });
        
        setIsLoading(true);
        setReport(null);
        try {
            const result = await getBusinessReport(language);
            // The action returns either a summary or an error, never both, so
            // narrow on the property rather than reading both off the union.
            if ('error' in result) {
                throw new Error(result.error);
            }
            trackFeature('report.open');
            setReport(result.summary ?? null);
        } catch (error) {
            toast({
                variant: 'destructive',
                title: t('reports.generationFailedTitle'),
                description: error instanceof Error ? error.message : String(error),
            });
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <div className="p-4 md:p-6 space-y-6">
            <Card className="shadow-lg">
                <CardHeader>
                    <CardTitle>{t('reports.title')}</CardTitle>
                    <CardDescription>
                        {t('reports.description')}
                    </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-wrap gap-2">
                    {/* The report is written by Blink's AI (and saved to the history there): it needs the internet. */}
                    <OnlineOnly>
                        <Button onClick={handleGenerateReport} disabled={isLoading}>
                            {isLoading ? (
                                <Loader2 className="me-2 h-4 w-4 animate-spin" />
                            ) : (
                                <FileText className="me-2 h-4 w-4" />
                            )}
                            {t('reports.generateButton')}
                        </Button>
                    </OnlineOnly>
                    {/* Saved reports live at /reports/ai-history, which nothing
                        used to link to. */}
                    <Button variant="outline" asChild>
                        <Link href="/reports/ai-history">
                            <History className="me-2 h-4 w-4" />
                            {t('reports.history.viewButton')}
                        </Link>
                    </Button>
                </CardContent>
            </Card>

            {isLoading && (
                <Card>
                    <CardContent className="p-6">
                        <div className="space-y-4">
                            <div className="flex items-center space-x-4 rtl:space-x-reverse">
                                <Loader2 className="h-8 w-8 animate-spin text-primary" />
                                <div>
                                    <p className="font-semibold">{t('reports.loadingTitle')}</p>
                                    <p className="text-sm text-muted-foreground">{t('reports.loadingDescription')}</p>
                                </div>
                            </div>
                            <Skeleton className="h-4 w-full" />
                            <Skeleton className="h-4 w-full" />
                            <Skeleton className="h-4 w-3/4" />
                        </div>
                    </CardContent>
                </Card>
            )}

            {report && (
                <Card>
                    <CardHeader>
                        <CardTitle>{t('reports.summaryTitle')}</CardTitle>
                    </CardHeader>
                    <CardContent>
                        <div 
                            className="prose prose-sm dark:prose-invert max-w-none"
                            dangerouslySetInnerHTML={{ __html: safeReportHtml }}
                        />
                    </CardContent>
                </Card>
            )}
        </div>
    );
}
