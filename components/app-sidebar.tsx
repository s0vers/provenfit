"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import {
  FileTextIcon,
  LayoutDashboardIcon,
  SearchIcon,
  UserRoundIcon,
} from "lucide-react"

import { BrandMark, productName } from "@/components/brand"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from "@/components/ui/sidebar"

const nav = [
  { href: "/", label: "Overview", icon: LayoutDashboardIcon },
  { href: "/profile", label: "User information", icon: UserRoundIcon },
  { href: "/search", label: "Find jobs", icon: SearchIcon },
  { href: "/applications", label: "Applications", icon: FileTextIcon },
]

export function AppSidebar() {
  const pathname = usePathname()
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" render={<Link href="/" />}>
              <div className="flex aspect-square size-8 items-center justify-center text-foreground">
                <BrandMark />
              </div>
              <div className="flex flex-col gap-0.5 leading-none">
                <span className="font-display text-lg leading-none">
                  {productName}
                </span>
                <span className="text-xs text-muted-foreground">
                  Jobs you truly fit
                </span>
              </div>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {nav.map((item) => (
                <SidebarMenuItem key={item.href}>
                  <SidebarMenuButton
                    tooltip={item.label}
                    isActive={
                      item.href === "/"
                        ? pathname === "/"
                        : pathname.startsWith(item.href)
                    }
                    render={<Link href={item.href} />}
                  >
                    <item.icon />
                    <span>{item.label}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <p className="px-2 pb-1 text-xs text-pretty text-muted-foreground group-data-[collapsible=icon]:hidden">
          Grounded in your resume with hybrid retrieval over Postgres and
          pgvector. Your data is stored on this machine.
        </p>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}
