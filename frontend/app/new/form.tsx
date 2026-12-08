"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";

import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useRouter } from "next/navigation";
import { AutocompletedTool, ToolSearch, SuggestedTool } from "./tool-search";
import { useEffect, useState } from "react";
import { User } from "@/lib/user";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Trash, Loader2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { ToolLogo } from "@/components/tool-logo";
import { toast } from "sonner";
import { useCreatePost } from "@/lib/queries/use-post-actions";
import {
  MAX_GOAL_LENGTH,
  alternativesTitle,
  goalLabel,
  goalPlaceholders,
  postTypeLabel,
  type PostType,
} from "@/lib/post";
import { GoalCounter } from "@/components/goal-counter";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export const formSchema = z.object({
  type: z.enum(["playbook", "comparison", "alternatives"], {
    required_error: "Please select a post type.",
  }),
  // Alternatives posts only: the tool they are alternatives to. It is not in
  // `tools`; the backend links it as one of the post's tools.
  subject_tool_id: z.string().uuid().optional(),
  name: z.string(),
  tools: z.array(z.string().uuid()),
  suggested_tools: z
    .array(
      z.object({
        name: z.string(),
        description: z.string(),
        website: z.string(),
        categories: z.array(z.number()),
      })
    )
    .optional(),
  // Length is checked in superRefine below, not here. A field-level failure
  // makes Zod skip superRefine entirely, so a too-long goal used to hide the
  // name and tool-count errors — people fixed one thing, resubmitted, and were
  // shown the next. Keeping the user-reachable rules together means they all
  // report at once.
  description: z.string(),
  // Optional. "" is the "not answered" value the Select starts on, and the
  // backend stores it as NULL. The three levels mirror the CHECK constraint on
  // posts.experience_level.
  experience_level: z
    .enum(["", "beginner", "intermediate", "advanced"])
    .optional(),
}).superRefine((data, ctx) => {
  // Mirrors the "{Type} name" label above the input, so the error reads the
  // same way the field is introduced.
  const typeLabel = postTypeLabel(data.type);

  if (data.description.length > MAX_GOAL_LENGTH) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `Goal must be at most ${MAX_GOAL_LENGTH} characters long.`,
      path: ["description"],
    });
  }

  if (data.name.length < 2) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `${typeLabel} name must be at least 2 characters.`,
      path: ["name"],
    });
  }

  const totalTools = data.tools.length + (data.suggested_tools?.length || 0);

  if (data.type === "playbook" && totalTools < 1) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "A playbook requires at least 1 tool",
      path: ["tools"],
    });
  }

  if (data.type === "comparison" && totalTools < 2) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `A ${data.type} requires at least 2 tools (you have ${totalTools})`,
      path: ["tools"],
    });
  }

  if (data.type === "alternatives") {
    if (!data.subject_tool_id) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Pick the tool these are alternatives to",
        path: ["subject_tool_id"],
      });
    }
    // The subject is not counted here: these are the tools to use instead.
    const alternatives = totalTools - (data.subject_tool_id && data.tools.includes(data.subject_tool_id) ? 1 : 0);
    if (alternatives < 2) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `An alternative requires at least 2 alternatives (you have ${alternatives})`,
        path: ["tools"],
      });
    }
  }
});

// A playbook now covers one OR MORE tools — it absorbed the old "combo"
// type, which was only ever a playbook about several of them.
const postTypeMetadata = {
  playbook: {
    max_tools: 10,
  },
  comparison: {
    max_tools: 10,
  },
  // The subject is the tenth tool.
  alternatives: {
    max_tools: 9,
  },
} as const satisfies Record<PostType, { max_tools: number }>;

export function PostCreationForm({
  user,
  type,
}: {
  user: User;
  type: PostType;
}) {
  const [, setToolName] = useState<string | undefined>(undefined);
  // Alternatives posts: the tool they replace, and whether the author has
  // typed their own title (until then it follows "Alternatives to {subject}").
  const [subjectTool, setSubjectTool] = useState<AutocompletedTool | null>(null);
  const [nameEdited, setNameEdited] = useState(false);
  const [suggestedTools, setSuggestedTools] = useState<SuggestedTool[]>([]);
  const [isNavigating, setIsNavigating] = useState(false);

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      type: type,
      name: "",
      tools: [],
      suggested_tools: [],
      description: "",
      experience_level: "",
    },
  });

  const router = useRouter();
  const createPostMutation = useCreatePost();

  async function onSubmit(data: z.infer<typeof formSchema>) {
    // Prepare the data with suggested tools
    const submitData = {
      ...data,
      subject_tool_id: data.type === "alternatives" ? data.subject_tool_id : undefined,
      suggested_tools: suggestedTools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        website: tool.website,
        categories: tool.categories,
      })),
    };

    createPostMutation.mutate(submitData, {
      onSuccess: (response) => {
        setIsNavigating(true);
        router.push(`/${user.username}/${response.slug}/edit`);
      },
      onError: (error) => {
        const errorMessage = error.message;

        // Check if it's a duplicate slug error (409)
        if (errorMessage.includes("already exists") || errorMessage.includes("duplicate")) {
          toast.error("Post already exists", {
            description:
              errorMessage || "You cannot have two posts with the same name.",
          });
          form.setFocus("name");
        } else {
          toast.error("Error creating post", {
            description:
              errorMessage || "Failed to create post. Please try again.",
          });
        }
      },
    });
  }

  const [knownTools, setKnownTools] = useState<Map<string, AutocompletedTool>>(
    new Map()
  );

  const postType = form.watch("type");

  // The title follows the subject until the author types their own; leaving
  // the alternatives type drops a title that was only ever the default.
  const chooseSubject = (tool: AutocompletedTool | null) => {
    setSubjectTool(tool);
    form.setValue("subject_tool_id", tool?.id, { shouldValidate: form.formState.isSubmitted });
    if (tool) {
      // Listed as an alternative already: it is the subject now.
      form.setValue("tools", form.getValues("tools").filter((id) => id !== tool.id));
    }
    if (!nameEdited) {
      form.setValue("name", tool ? alternativesTitle(tool.name) : "", { shouldValidate: form.formState.isSubmitted });
    }
  };

  useEffect(() => {
    if (postType !== "alternatives" && !nameEdited && subjectTool) {
      form.setValue("name", "");
    }
    if (postType === "alternatives" && !nameEdited && subjectTool) {
      form.setValue("name", alternativesTitle(subjectTool.name));
    }
  }, [postType, nameEdited, subjectTool, form]);

  useEffect(() => {
    const tools = form.getValues("tools");
    const totalTools = tools.length + suggestedTools.length;
    const max = postTypeMetadata[postType]!.max_tools;

    if (totalTools > max) {
      // If we have more tools than allowed, prioritize regular tools
      const toolsToKeep = Math.min(tools.length, max);
      const suggestedToKeep = Math.max(0, max - toolsToKeep);

      form.setValue("tools", tools.slice(0, toolsToKeep));
      setSuggestedTools((prev) => prev.slice(0, suggestedToKeep));
    }

    // Update suggested_tools in form to trigger validation
    form.setValue("suggested_tools", suggestedTools.map(tool => ({
      name: tool.name,
      description: tool.description,
      website: tool.website,
      categories: tool.categories,
    })), { shouldValidate: true });
  }, [postType, form, suggestedTools]);

  const handleSuggestTool = (tool: SuggestedTool) => {
    const currentTools = form.getValues("tools");
    const totalTools = currentTools.length + suggestedTools.length;
    const max = postTypeMetadata[postType]!.max_tools;

    if (totalTools < max) {
      setSuggestedTools((prev) => [...prev, tool]);
      setToolName(tool.name);
    }
  };

  const removeSuggestedTool = (toolId: string) => {
    setSuggestedTools((prev) => prev.filter((tool) => tool.id !== toolId));
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-8">
        <FormField
          control={form.control}
          name="type"
          render={({ field }) => (
            <FormItem className="space-y-3">
              <FormLabel>Post Type</FormLabel>
              <FormControl>
                <RadioGroup
                  onValueChange={field.onChange}
                  defaultValue={field.value}
                  className="flex flex-col space-y-1 sm:flex-row sm:space-y-0 sm:space-x-4"
                >
                  <FormItem className="flex items-center space-x-3 space-y-0">
                    <FormControl>
                      <RadioGroupItem value="playbook" />
                    </FormControl>
                    <FormLabel className="font-normal">Playbook</FormLabel>
                  </FormItem>
                  <FormItem className="flex items-center space-x-3 space-y-0">
                    <FormControl>
                      <RadioGroupItem value="comparison" />
                    </FormControl>
                    <FormLabel className="font-normal">Comparison</FormLabel>
                  </FormItem>
                  <FormItem className="flex items-center space-x-3 space-y-0">
                    <FormControl>
                      <RadioGroupItem value="alternatives" />
                    </FormControl>
                    <FormLabel className="font-normal">Alternative</FormLabel>
                  </FormItem>
                </RadioGroup>
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="name"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{postTypeLabel(postType)} name</FormLabel>
              <FormControl>
                <Input
                  {...field}
                  onChange={(e) => {
                    field.onChange(e);
                    // From the first keystroke the title is the author's,
                    // even if they empty it to start again.
                    setNameEdited(true);
                  }}
                />
              </FormControl>
              {/* <FormDescription>
                This is your public display name.
              </FormDescription> */}
              <FormMessage />
            </FormItem>
          )}
        />
        {postType === "alternatives" && (
          <FormField
            control={form.control}
            name="subject_tool_id"
            render={() => (
              <FormItem className="flex flex-col">
                <FormLabel>Alternatives to which tool?</FormLabel>
                <FormDescription>
                  The tool people want to replace. It must already be on StackHub.
                </FormDescription>
                {subjectTool ? (
                  <Card className="min-h-16">
                    <CardContent className="p-3">
                      <div className="flex flex-row gap-4 items-center justify-between">
                        <div className="flex items-center gap-4">
                          <ToolLogo name={subjectTool.name} logoUrl={subjectTool.logo_url} size="sm" />
                          <div className="font-medium">{subjectTool.name}</div>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          aria-label={`Remove ${subjectTool.name}`}
                          onClick={() => chooseSubject(null)}
                        >
                          <Trash color="red" />
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ) : (
                  <ToolSearch disabled={false} onSelect={(tool) => chooseSubject(tool)} />
                )}
                <FormMessage />
              </FormItem>
            )}
          />
        )}
        <FormField
          control={form.control}
          name="tools"
          render={({ field }) => (
            <FormItem className="flex flex-col">
              <FormLabel>{postType === "alternatives" ? "Alternatives" : "Tools featured"}</FormLabel>
              <FormDescription>
                {postType === "playbook"
                  ? "Select one or more tools for your playbook (max 10)"
                  : postType === "comparison"
                    ? "Select at least 2 tools for your comparison (max 10)"
                    : "Select at least 2 tools to use instead (max 9)"}
              </FormDescription>

              {/* Regular tools */}
              {field.value
                .map((toolId) => knownTools.get(toolId)!)
                .filter(Boolean)
                .map((tool) => (
                  <Card className="min-h-16" key={tool.id}>
                    <CardContent className="p-3">
                      <div className="flex flex-row gap-4 items-center justify-between">
                        <div className="flex items-center gap-4">
                          <ToolLogo
                            name={tool.name}
                            logoUrl={tool.logo_url}
                            size="sm"
                          />
                          <div>
                            <div className="font-medium">{tool.name}</div>
                          </div>
                        </div>
                        <Button
                          variant="ghost"
                          onClick={() =>
                            form.setValue(
                              "tools",
                              field.value.filter((id) => id !== tool.id)
                            )
                          }
                        >
                          <Trash color="red" />
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ))}

              {/* Suggested tools */}
              {suggestedTools.map((tool) => (
                <Card
                  className="min-h-16 border-orange-200 bg-orange-50"
                  key={tool.id}
                >
                  <CardContent className="p-3">
                    <div className="flex flex-row gap-4 items-center justify-between">
                      <div className="flex items-center gap-4">
                        <div className="w-8 h-8 bg-orange-200 rounded flex items-center justify-center text-orange-600 text-sm font-bold">
                          {tool.name.charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <div className="font-medium">{tool.name}</div>
                          <div className="text-sm text-orange-600">
                            ⏳ Pending approval
                          </div>
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        onClick={() => removeSuggestedTool(tool.id)}
                      >
                        <Trash color="red" />
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))}

              <ToolSearch
                disabled={
                  field.value.length + suggestedTools.length >=
                  postTypeMetadata[postType]!.max_tools
                }
                onSelect={(tool) => {
                  if (postType === "alternatives" && tool.id === subjectTool?.id) {
                    toast.info(`${tool.name} is the tool these are alternatives to.`);
                    return;
                  }
                  if (!field.value.includes(tool.id)) {
                    setKnownTools((prev) => new Map(prev).set(tool.id, tool));
                    form.setValue("tools", [...field.value, tool.id]);
                    setToolName(tool.name);
                  }
                }}
                onSuggestTool={handleSuggestTool}
              />

              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="description"
          render={({ field }) => (
            <FormItem className="flex flex-col">
              <FormLabel>{goalLabel(postType)}</FormLabel>
              <FormDescription>
                Great goals are short and self-explanatory
              </FormDescription>
              <FormControl>
                <Textarea
                  className="resize-none"
                  placeholder={goalPlaceholders[postType]}
                  {...field}
                />
              </FormControl>
              <GoalCounter length={field.value.length} />
              <FormMessage />
            </FormItem>
          )}
        />
        {/* Optional on purpose: this screen already asks a lot before anyone
            can publish, and a required dropdown here is friction on the step
            with the highest drop-off. */}
        <FormField
          control={form.control}
          name="experience_level"
          render={({ field }) => (
            <FormItem className="flex flex-col">
              <FormLabel>
                Experience level{" "}
                <span className="font-normal text-muted-foreground">
                  Optional
                </span>
              </FormLabel>
              <FormDescription>
                What experience level should someone have to get the most out of
                this {postTypeLabel(postType).toLowerCase()}?
              </FormDescription>
              <Select
                onValueChange={field.onChange}
                value={field.value ?? ""}
              >
                <FormControl>
                  <SelectTrigger className="sm:w-64">
                    <SelectValue placeholder="Select a level" />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  <SelectItem value="beginner">Beginner</SelectItem>
                  <SelectItem value="intermediate">Intermediate</SelectItem>
                  <SelectItem value="advanced">Advanced</SelectItem>
                </SelectContent>
              </Select>
              <FormMessage />
            </FormItem>
          )}
        />
        <Button type="submit" disabled={createPostMutation.isPending || isNavigating}>
          {(createPostMutation.isPending || isNavigating) && (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          )}
          {(createPostMutation.isPending || isNavigating) ? "Creating..." : `Create ${postTypeLabel(postType).toLowerCase()}`}
        </Button>
      </form>
    </Form>
  );
}
