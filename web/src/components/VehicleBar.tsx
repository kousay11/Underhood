import { Car, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export interface Vehicle {
  make: string;
  model: string;
  year: string;
}

const MAKES = [
  "Peugeot", "Renault", "Citroën", "Dacia", "Toyota", "Hyundai", "Kia", "Nissan",
  "Volkswagen", "Mercedes", "BMW", "Ford", "Opel", "Mitsubishi", "Suzuki", "BYD", "Toutes",
];

export function VehicleBar({ value, onChange, disabled }: {
  value: Vehicle;
  onChange: (v: Vehicle) => void;
  disabled?: boolean;
}) {
  const dirty = value.make !== "Toutes" || value.model !== "" || value.year !== "";
  return (
    <div className="grid grid-cols-[1.2fr_1fr_auto] items-end gap-2">
      <div className="space-y-1">
        <Label>Marque</Label>
        <Select
          value={value.make}
          onValueChange={(make) => onChange({ ...value, make })}
          disabled={disabled}
        >
          <SelectTrigger className="h-8 text-xs" aria-label="Marque">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {MAKES.map((m) => (
              <SelectItem key={m} value={m}>{m}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1">
        <Label>Modèle</Label>
        <Input
          className="h-8 text-xs"
          placeholder="208, Clio 4, i10…"
          value={value.model}
          disabled={disabled}
          onChange={(e) => onChange({ ...value, model: e.target.value })}
        />
      </div>
      <div className="space-y-1">
        <Label>Année</Label>
        <Input
          className="h-8 w-[72px] text-xs"
          placeholder="2019"
          inputMode="numeric"
          value={value.year}
          disabled={disabled}
          onChange={(e) => onChange({ ...value, year: e.target.value.replace(/\D/g, "").slice(0, 4) })}
        />
      </div>
      {dirty && (
        <div className="-mt-5 col-span-3 flex items-center justify-between">
          <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
            <Car className="size-3" />
            {value.make === "Toutes" ? "Toutes marques" : `${value.make} ${value.model}`.trim()}
            {value.year ? ` (${value.year})` : ""}
          </span>
          <Button variant="ghost" size="sm" className="h-6 px-2 text-[11px]" onClick={() => onChange({ make: "Toutes", model: "", year: "" })}>
            <RotateCcw className="size-3" /> réinitialiser
          </Button>
        </div>
      )}
    </div>
  );
}
