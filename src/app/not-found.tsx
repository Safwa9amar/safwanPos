import Link from "next/link";
import { cookies } from "next/headers";
import { FileQuestion, Home } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/**
 * 404 page. A server component, so it can read the same `language` cookie the
 * root layout uses and render in the right language on the first paint rather
 * than flashing English.
 */
const COPY = {
  en: {
    code: "404",
    title: "Page not found",
    description:
      "The page you were looking for does not exist, or it has been moved. Check the address, or head back to the dashboard.",
    home: "Go to dashboard",
  },
  ar: {
    code: "٤٠٤",
    title: "الصفحة غير موجودة",
    description:
      "الصفحة التي تبحث عنها غير موجودة أو تم نقلها. تحقّق من العنوان أو عُد إلى لوحة التحكم.",
    home: "الذهاب إلى لوحة التحكم",
  },
} as const;

export default async function NotFound() {
  const value = (await cookies()).get("language")?.value;
  const t = value === "ar" ? COPY.ar : COPY.en;

  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-background p-4">
      <Card className="w-full max-w-lg">
        <CardHeader>
          <div className="mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-muted">
            <FileQuestion className="h-6 w-6 text-muted-foreground" aria-hidden />
          </div>
          <p className="text-sm font-medium text-muted-foreground">{t.code}</p>
          <CardTitle>{t.title}</CardTitle>
          <CardDescription>{t.description}</CardDescription>
        </CardHeader>
        <CardFooter>
          <Button asChild>
            <Link href="/">
              <Home className="me-2 h-4 w-4" aria-hidden />
              {t.home}
            </Link>
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
