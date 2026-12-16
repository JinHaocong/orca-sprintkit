import { Row, Stack, Text, Heading, Separator } from 'orca'
import { reportView } from './reports.ts'
import type { RecordMap, Template } from './domain.ts'
export function Report({ template, facts }: { template: Template; facts: RecordMap }) {
  const view = reportView(template, facts)
  return (
    <Stack gap="sm">
      <Heading>{view.title}</Heading>
      {view.rows.map(({ label, value }, index) =>
        view.format === 'table' ? (
          <Stack key={String(index)} gap="xs">
            <Separator />
            <Row wrap justify="between">
              <Text weight="medium">{label}</Text>
              <Text>{value}</Text>
            </Row>
          </Stack>
        ) : (
          <Stack key={String(index)} gap="xs">
            <Text weight="medium">{label}</Text>
            <Text>{value}</Text>
          </Stack>
        ),
      )}
    </Stack>
  )
}
