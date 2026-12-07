import React, { useState } from "react";
import { Command } from "cmdk";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { cn } from "@/lib/utils";
import { useFetchModels } from "@workspace/api-client-react";
import { ChevronDown, Check, Loader2, Search } from "lucide-react";

interface ModelPickerProps {
  apiKey: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}

export function ModelPicker({ apiKey, value, onChange, disabled }: ModelPickerProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  
  const fetchModels = useFetchModels();
  
  // Only fetch models when popover is opened
  const models = fetchModels.data?.models || [];
  
  const handleOpen = (isOpen: boolean) => {
    setOpen(isOpen);
    if (isOpen && apiKey && !models.length && !fetchModels.isPending) {
      fetchModels.mutate({ data: { openRouterApiKey: apiKey } });
    }
  };

  const filteredModels = models.filter((m) => 
    m.name.toLowerCase().includes(search.toLowerCase()) || 
    m.id.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <Popover open={open} onOpenChange={handleOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className="w-full justify-between"
          disabled={disabled}
        >
          <span className="truncate">
            {value || "Select a model..."}
          </span>
          <ChevronDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[400px] p-0" align="start">
        <div className="flex flex-col border-b p-2">
          <div className="flex items-center rounded-md border px-3 h-10 w-full focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2">
            <Search className="mr-2 h-4 w-4 shrink-0 opacity-50" />
            <input
              className="flex w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50"
              placeholder="Search models..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
        <div className="max-h-[300px] overflow-y-auto p-1">
          {!apiKey ? (
            <div className="p-4 text-center text-sm text-muted-foreground">
              Please enter your OpenRouter API Key first.
            </div>
          ) : fetchModels.isPending ? (
            <div className="flex items-center justify-center p-4 text-sm text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Fetching models...
            </div>
          ) : fetchModels.isError ? (
            <div className="p-4 text-center text-sm text-destructive">
              Failed to fetch models. Check your API key.
            </div>
          ) : filteredModels.length === 0 ? (
            <div className="p-4 text-center text-sm text-muted-foreground">
              No models found.
            </div>
          ) : (
            <div className="flex flex-col gap-1">
              {filteredModels.map((model) => (
                <div
                  key={model.id}
                  className={cn(
                    "relative flex cursor-pointer select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none hover:bg-accent hover:text-accent-foreground",
                    value === model.id ? "bg-accent text-accent-foreground" : ""
                  )}
                  onClick={() => {
                    onChange(model.id);
                    setOpen(false);
                  }}
                >
                  <div className="flex flex-col flex-1 truncate">
                    <span className="font-medium">{model.name}</span>
                    <span className="text-xs text-muted-foreground truncate">{model.id}</span>
                  </div>
                  {value === model.id && (
                    <Check className="ml-auto h-4 w-4 shrink-0 text-primary" />
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
