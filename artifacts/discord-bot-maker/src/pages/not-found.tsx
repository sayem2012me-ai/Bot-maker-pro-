import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { AlertTriangle } from "lucide-react";

export default function NotFound() {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-background text-foreground">
      <AlertTriangle className="h-12 w-12 text-destructive mb-4" />
      <h1 className="text-2xl font-bold mb-2 tracking-tight">404 - Unknown Sector</h1>
      <p className="text-muted-foreground mb-6">This coordinate does not exist in the navigation computer.</p>
      <Link href="/">
        <Button variant="outline">Return to Console</Button>
      </Link>
    </div>
  );
}
