"use client";

import { useState, useEffect, FormEvent } from "react";
import {
  User,
  AtSign,
  Mail,
  Link as LinkIcon,
  Building2,
  MapPin,
  Linkedin,
  Twitter,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Loader } from "@/components/loader";
import { AvatarEditor } from "./avatar-editor";
import { useAuth } from "@/lib/queries/use-auth";
import { useUpdateProfile } from "@/lib/queries/use-profile-actions";
import { usernameProblem } from "@/lib/username";
import { toast } from "sonner";
import { createClient } from "@/utils/supabase/client";

export function ProfileTab() {
  const auth = useAuth();
  const updateProfile = useUpdateProfile();
  const [email, setEmail] = useState<string>("");

  useEffect(() => {
    const getEmail = async () => {
      const supabase = createClient();
      const { data: { user: authUser } } = await supabase.auth.getUser();

      if (authUser?.email) {
        setEmail(authUser.email);
      }
    };
    getEmail();
  }, []);

  if (auth.isLoading || auth.data?.status !== 'authenticated') {
    return <Loader />;
  }

  const user = auth.data.user;

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);

    const username = formData.get("username") as string;
    const bio = formData.get("bio") as string;
    const website = formData.get("website") as string;
    const company = formData.get("company") as string;
    const location = formData.get("location") as string;
    const linkedin = formData.get("linkedin") as string;
    const twitter = formData.get("twitter") as string;

    const updates: {
      username?: string;
      bio?: string;
      website?: string;
      company?: string;
      location?: string;
      linkedin?: string;
      twitter?: string;
    } = {};

    if (username && username !== user.username) {
      // Checked here so the reason is shown; the server enforces the same rule.
      const problem = usernameProblem(username);
      if (problem) {
        toast.error(problem);
        return;
      }
      updates.username = username;
    }

    if (bio !== undefined && bio.trim() !== "") {
      updates.bio = bio;
    }

    if (website !== undefined && website.trim() !== "") {
      updates.website = website;
    }

    // Contact fields are always sent so they can be edited or cleared.
    updates.company = company ?? "";
    updates.location = location ?? "";
    updates.linkedin = linkedin ?? "";
    updates.twitter = twitter ?? "";

    if (Object.keys(updates).length > 0) {
      updateProfile.mutate(updates);
    }
  };

  return (
    <div className="space-y-6">
      {/* Profile Picture Section */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <User className="w-5 h-5" />
            Profile picture
          </CardTitle>
        </CardHeader>
        <CardContent>
          <AvatarEditor user={user} />
        </CardContent>
      </Card>

      {/* Basic Information */}
      <Card>
        <CardHeader>
          <CardTitle>Basic information</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <Label htmlFor="username" className="flex items-center gap-2">
                  <AtSign className="w-4 h-4" />
                  Username
                </Label>
                <Input
                  id="username"
                  name="username"
                  defaultValue={user.username}
                  placeholder="Enter your username"
                  minLength={3}
                />
              </div>
              <div>
                <Label htmlFor="email" className="flex items-center gap-2">
                  <Mail className="w-4 h-4" />
                  Email
                </Label>
                <Input
                  id="email"
                  name="email"
                  type="email"
                  value={email}
                  disabled
                  placeholder="Enter your email"
                  className="bg-muted"
                />
                <p className="text-xs text-muted-foreground mt-1">
                  Email is managed through your account settings
                </p>
              </div>
            </div>

            <div>
              <Label htmlFor="bio">Bio</Label>
              <Textarea
                id="bio"
                name="bio"
                defaultValue={user.bio || ""}
                placeholder="Tell us about yourself..."
                rows={3}
                maxLength={500}
              />
              <p className="text-sm text-muted-foreground mt-1">
                Brief description for your profile (max 500 characters)
              </p>
            </div>

            <div>
              <Label htmlFor="website" className="flex items-center gap-2">
                <LinkIcon className="w-4 h-4" />
                Website
              </Label>
              <Input
                id="website"
                name="website"
                type="url"
                defaultValue={user.website || ""}
                placeholder="https://your-website.com"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <Label htmlFor="company" className="flex items-center gap-2">
                  <Building2 className="w-4 h-4" />
                  Company
                </Label>
                <Input
                  id="company"
                  name="company"
                  defaultValue={user.company || ""}
                  placeholder="Where you work"
                />
              </div>
              <div>
                <Label htmlFor="location" className="flex items-center gap-2">
                  <MapPin className="w-4 h-4" />
                  Location
                </Label>
                <Input
                  id="location"
                  name="location"
                  defaultValue={user.location || ""}
                  placeholder="City, Country"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <Label htmlFor="linkedin" className="flex items-center gap-2">
                  <Linkedin className="w-4 h-4" />
                  LinkedIn
                </Label>
                <Input
                  id="linkedin"
                  name="linkedin"
                  defaultValue={user.linkedin || ""}
                  placeholder="username or profile URL"
                />
              </div>
              <div>
                <Label htmlFor="twitter" className="flex items-center gap-2">
                  <Twitter className="w-4 h-4" />
                  X (Twitter)
                </Label>
                <Input
                  id="twitter"
                  name="twitter"
                  defaultValue={user.twitter || ""}
                  placeholder="username"
                />
              </div>
            </div>

            <div className="flex justify-end pt-4">
              <Button type="submit" disabled={updateProfile.isPending}>
                {updateProfile.isPending ? "Saving..." : "Save Changes"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
