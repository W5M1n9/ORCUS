"use client";

import * as React from "react";

import { useQueryClient } from "@tanstack/react-query";
import { Loader2Icon, UserRound } from "lucide-react";
import { toast } from "sonner";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CURRENT_USER_QUERY_KEY } from "@/hooks/use-current-user";
import { t } from "@/i18n";
import { api, type UserProfile } from "@/lib/api";
import type { CurrentUser } from "@/lib/auth";

// AVATAR_SIDE is the side pictures are scaled to before the upload. One of this
// size is a fraction of the server's 512 KiB limit, whatever it shows.
const AVATAR_SIDE = 256;
// AVATAR_TYPES is what the file picker offers: the types the server accepts.
const AVATAR_TYPES = "image/png,image/jpeg,image/webp,image/gif";

// shrinkAvatar scales picture to fit AVATAR_SIDE × AVATAR_SIDE and encodes it
// as PNG, so a phone photo becomes a small upload. An animated picture keeps
// its first frame. It rejects with a message when the browser cannot read it.
async function shrinkAvatar(picture: Blob): Promise<Blob> {
  const url = URL.createObjectURL(picture);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error(t("The file is not a readable image")));
      img.src = url;
    });
    const scale = Math.min(1, AVATAR_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error(t("The file is not a readable image"));
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error(t("The file is not a readable image")));
      }, "image/png");
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ProfileUser is what the dialog reads of the signed-in user; NavUser passes
// what the sidebar has.
type ProfileUser = Pick<CurrentUser, "name" | "username" | "displayName" | "avatar">;

// ProfileForm is the content of the dialog. It mounts with every opening, so
// its fields start from the current profile and a cancelled edit is dropped.
// A picture is uploaded as soon as it is picked; the display name is saved
// with the form.
function ProfileForm({ user, onDone }: { readonly user: ProfileUser; readonly onDone: () => void }) {
  const queryClient = useQueryClient();
  const [displayName, setDisplayName] = React.useState(user.displayName);
  const [avatar, setAvatar] = React.useState(user.avatar);
  const [uploading, setUploading] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const fileInput = React.useRef<HTMLInputElement>(null);
  const busy = uploading || saving;

  // showProfile previews the server's answer and puts it into the profile the
  // sidebar reads, which is then requested again to be sure.
  function showProfile(profile: UserProfile) {
    setAvatar(profile.avatar);
    queryClient.setQueryData<CurrentUser>(CURRENT_USER_QUERY_KEY, (current) =>
      current
        ? {
            ...current,
            displayName: profile.display_name,
            name: profile.display_name || current.username,
            avatar: profile.avatar,
          }
        : current,
    );
    void queryClient.invalidateQueries({ queryKey: CURRENT_USER_QUERY_KEY });
  }

  async function uploadPicture(picture: File) {
    setUploading(true);
    try {
      showProfile(await api.uploadAvatar(await shrinkAvatar(picture)));
      toast.success(t("Picture updated"));
    } catch (err) {
      toast.error(t("Upload failed: {error}", { error: (err as Error).message }));
    } finally {
      setUploading(false);
    }
  }

  async function removePicture() {
    setUploading(true);
    try {
      showProfile(await api.removeAvatar());
    } catch (err) {
      toast.error(t("Change failed: {error}", { error: (err as Error).message }));
    } finally {
      setUploading(false);
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      showProfile(await api.updateProfile(displayName));
      toast.success(t("Profile updated"));
      onDone();
    } catch (err) {
      toast.error(t("Change failed: {error}", { error: (err as Error).message }));
    } finally {
      setSaving(false);
    }
  }

  function pickPicture(e: React.ChangeEvent<HTMLInputElement>) {
    const picture = e.target.files?.[0];
    // Cleared, so picking the same file again after a failure is a change.
    e.target.value = "";
    if (picture) void uploadPicture(picture);
  }

  return (
    <form onSubmit={save}>
      <DialogHeader>
        <DialogTitle>{t("My profile")}</DialogTitle>
        <DialogDescription>{t("Change the picture and the name shown in the console.")}</DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-5 py-4">
        <div className="flex items-center gap-4">
          <Avatar className="h-16 w-16">
            <AvatarImage src={avatar || undefined} alt={user.name} />
            <AvatarFallback>
              <UserRound className="size-6" />
            </AvatarFallback>
          </Avatar>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={() => fileInput.current?.click()}>
              {uploading && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
              {uploading ? t("Uploading…") : t("Change picture")}
            </Button>
            {avatar && (
              <Button type="button" variant="outline" disabled={busy} onClick={() => void removePicture()}>
                {t("Remove picture")}
              </Button>
            )}
            <input ref={fileInput} type="file" accept={AVATAR_TYPES} className="hidden" onChange={pickPicture} />
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="profile-display-name">{t("Display name")}</Label>
          <Input
            id="profile-display-name"
            value={displayName}
            placeholder={user.username}
            maxLength={64}
            autoComplete="off"
            aria-describedby="profile-display-name-help"
            disabled={saving}
            onChange={(e) => setDisplayName(e.target.value)}
          />
          <p id="profile-display-name-help" className="text-muted-foreground text-xs">
            {t("Shown instead of your username. Leave it empty to show the username.")}
          </p>
        </div>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone} disabled={saving}>
          {t("Cancel")}
        </Button>
        <Button type="submit" disabled={busy}>
          {saving ? t("Saving…") : t("Save")}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function ProfileDialog({
  open,
  onOpenChange,
  user,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly user: ProfileUser;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <ProfileForm user={user} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}
