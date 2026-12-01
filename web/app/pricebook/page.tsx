"use client"

import { useQuery } from "@tanstack/react-query"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

export const dynamic = "force-dynamic"

interface PriceBookItem {
  price_book_item_id: string
  name: string
  description: string
  item_type: string
  unit_price: string
  taxable: boolean
}

async function fetchPriceBook(): Promise<PriceBookItem[]> {
  const res = await fetch("/api/pricebook")
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? "Failed to load price book")
  return data
}

const currency = (n: number | string) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(n))

export default function PriceBookPage() {
  const { data, error, isLoading } = useQuery({ queryKey: ["pricebook"], queryFn: fetchPriceBook })

  return (
    <main className="p-6 max-w-4xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Price Book</h1>
        <p className="text-sm text-muted-foreground">Flat list for the Starter tier — no effective-dated pricing or tiers yet.</p>
      </div>

      {error && <p className="text-sm text-destructive">{(error as Error).message}</p>}

      <Card>
        <CardHeader>
          <CardTitle>Bill codes and parts</CardTitle>
          <CardDescription>{data?.length ?? 0} active items.</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Item</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Price</TableHead>
                <TableHead>Taxable</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(data ?? []).map((item) => (
                <TableRow key={item.price_book_item_id}>
                  <TableCell>
                    <div className="font-medium">{item.name}</div>
                    <div className="text-xs text-muted-foreground">{item.description}</div>
                  </TableCell>
                  <TableCell>
                    <Badge variant="secondary">{item.item_type}</Badge>
                  </TableCell>
                  <TableCell className="font-medium">{currency(item.unit_price)}</TableCell>
                  <TableCell>{item.taxable ? "Yes" : "No"}</TableCell>
                </TableRow>
              ))}
              {!isLoading && (data?.length ?? 0) === 0 && (
                <TableRow>
                  <TableCell colSpan={4} className="text-center text-muted-foreground py-8">
                    No price book items yet.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </main>
  )
}
