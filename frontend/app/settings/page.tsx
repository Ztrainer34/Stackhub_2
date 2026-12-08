"use client";

import { useEffect, useState } from "react";
import { User, Cookie, Building2 } from "lucide-react"

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/queries/use-auth";
import { useManagedCompanies } from "@/lib/queries/use-company";
import { ProfileTab } from "./profile-tab";
import { CookieSettings } from "./cookie-settings";
import { CompanyAccountCard } from "./company-account-card";
import { PersonCompaniesCard } from "./person-companies-card";
import { CompanyTab } from "./company-tab";

export default function SettingsPage() {
  const auth = useAuth();
  const user = auth.data?.status === "authenticated" ? auth.data.user : null;
  // The Company tab is for whoever manages a company page: the company's own
  // login, or a person who is one of its managers.
  const managed = useManagedCompanies(!!user);
  const companies = managed.data ?? [];
  const showCompanyTab = companies.length > 0;

  // Notifications link to /settings#company.
  const [tab, setTab] = useState("profile");
  useEffect(() => {
    if (window.location.hash === "#company") setTab("company");
  }, []);
  const activeTab = tab === "company" && !showCompanyTab ? "profile" : tab;

  return (
    <div className="container mx-auto py-8 px-4">
      <div className="max-w-4xl mx-auto">
        <div className="mb-8">
          <h1 className="text-3xl font-bold mb-2">Settings</h1>
          <p className="text-muted-foreground">
            Manage your account settings and preferences
          </p>
        </div>

        <Tabs value={activeTab} onValueChange={setTab} className="space-y-6">
          <TabsList className={cn("grid w-full h-auto", showCompanyTab ? "grid-cols-3" : "grid-cols-2")}>
            <TabsTrigger value="profile" className="flex items-center gap-2">
              <User className="w-4 h-4" />
              Profile
            </TabsTrigger>
            {showCompanyTab && (
              <TabsTrigger value="company" className="flex items-center gap-2">
                <Building2 className="w-4 h-4" />
                Company
              </TabsTrigger>
            )}
            <TabsTrigger value="privacy" className="flex items-center gap-2">
              <Cookie className="w-4 h-4" />
              Privacy
            </TabsTrigger>
          </TabsList>

          <TabsContent value="profile">
            {user && <CompanyAccountCard user={user} />}
            {user && user.account_type !== "company" && <PersonCompaniesCard user={user} />}
            <ProfileTab />
          </TabsContent>

          {showCompanyTab && user && (
            <TabsContent value="company">
              <CompanyTab companies={companies} viewerId={user.id} />
            </TabsContent>
          )}

          <TabsContent value="privacy">
            <CookieSettings />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
